import { Injectable, Logger, OnModuleInit, Inject } from '@nestjs/common'
import { Cron } from '@nestjs/schedule'
import { InjectRepository } from '@nestjs/typeorm'
import { Repository } from 'typeorm'
import Redis from 'ioredis'
import { v4 as uuidv4 } from 'uuid'
import { GridPoolEntity } from './grid-pool.entity'
import { DictionaryService } from '../dictionary/dictionary.service'
import { generateGrid } from '../grid-gen/grid-gen'
import { Trie } from '../grid-gen/trie'
import type { DictWord } from '../grid-gen/types'
import { REDIS_TOKEN } from '../common/redis.module'

const POOL_THRESHOLD = 20
const REPLENISH_LOCK_KEY = 'grid_pool_replenish_lock'
const REPLENISH_LOCK_TTL_SECONDS = 180
const REPLENISH_LOCK_RENEW_MS = 60_000
const REPLENISH_DEBOUNCE_MS = 30_000
const RELEASE_LOCK_SCRIPT = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`
const RENEW_LOCK_SCRIPT = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('EXPIRE', KEYS[1], tonumber(ARGV[2]))
end
return 0
`
const DIFFICULTIES = ['easy', 'standard', 'hard'] as const

/**
 * 网格池服务：预生成 + Redis 取用 + PG 持久化 + cron 补充
 * 对齐迭代2详细设计 §6.4
 */
@Injectable()
export class GridPoolService implements OnModuleInit {
  private readonly logger = new Logger(GridPoolService.name)
  private dictWords: DictWord[] = []
  private trie: Trie | null = null
  private replenishing: Promise<void> | null = null
  private lastTriggerAt = 0

  constructor(
    @InjectRepository(GridPoolEntity)
    private readonly repo: Repository<GridPoolEntity>,
    private readonly dictionaryService: DictionaryService,
    @Inject(REDIS_TOKEN) private readonly redis: Redis,
  ) {}

  async onModuleInit(): Promise<void> {
    const { words, trie } = await this.dictionaryService.loadAll()
    this.dictWords = words
    this.trie = trie
    // 启动时后台预热，避免 60 张网格生成阻塞 Nest 启动。
    this.triggerReplenish('startup', true)
  }

  /** 取一张可用网格（LPOP Redis，标记 PG used） */
  async acquire(difficulty: string): Promise<GridPoolEntity | null> {
    const id = await this.redis.lpop(`grid_pool:${difficulty}`)
    if (!id) {
      this.triggerReplenish('acquire')
      return null
    }
    const grid = await this.repo.findOne({ where: { id } })
    if (grid) {
      grid.status = 'used'
      await this.repo.save(grid)
    }
    return grid
  }

  async findById(id: string): Promise<GridPoolEntity | null> {
    return this.repo.findOne({ where: { id } })
  }

  /** 定时补充（每 10 分钟） */
  @Cron('*/10 * * * *')
  async cronReplenish(): Promise<void> {
    await this.replenishIfNeeded()
  }

  private triggerReplenish(reason: string, force = false): void {
    const now = Date.now()
    if (!force && now - this.lastTriggerAt < REPLENISH_DEBOUNCE_MS) return
    this.lastTriggerAt = now
    void this.replenishIfNeeded().catch((error: unknown) => {
      this.logger.warn(
        `grid pool replenish (${reason}) failed: ${(error as Error).message}`,
      )
    })
  }

  async replenishIfNeeded(): Promise<void> {
    if (!this.trie) return
    if (this.replenishing) return this.replenishing
    this.replenishing = this.doReplenish().finally(() => {
      this.replenishing = null
    })
    return this.replenishing
  }

  private async doReplenish(): Promise<void> {
    const token = uuidv4()
    const lock = await this.redis.set(
      REPLENISH_LOCK_KEY,
      token,
      'EX',
      REPLENISH_LOCK_TTL_SECONDS,
      'NX',
    )
    if (lock !== 'OK') {
      this.logger.debug('grid pool replenish skipped: lock held by another instance')
      return
    }
    let lockLost = false
    const renewal = setInterval(() => {
      void this.redis
        .eval(
          RENEW_LOCK_SCRIPT,
          1,
          REPLENISH_LOCK_KEY,
          token,
          REPLENISH_LOCK_TTL_SECONDS.toString(),
        )
        .then((renewed: unknown) => {
          if (Number(renewed) !== 1) {
            lockLost = true
            this.logger.warn('grid pool replenish lock lost before renewal')
          }
        })
        .catch((error: unknown) => {
          lockLost = true
          this.logger.warn(
            `grid pool replenish lock renewal failed: ${(error as Error).message}`,
          )
        })
    }, REPLENISH_LOCK_RENEW_MS)
    renewal.unref()
    try {
      for (const diff of DIFFICULTIES) {
        if (lockLost) break
        const count = await this.redis.llen(`grid_pool:${diff}`)
        if (count >= POOL_THRESHOLD) continue
        const need = POOL_THRESHOLD - count
        let generated = 0
        try {
          for (; generated < need; generated += 1) {
            if (lockLost) break
            await this.generateAndStore(diff)
          }
        } catch (error) {
          this.logger.warn(
            `grid pool replenish failed for ${diff} after ${generated} grids: ${(error as Error).message}`,
          )
        }
      }
    } finally {
      clearInterval(renewal)
      try {
        await this.redis.eval(RELEASE_LOCK_SCRIPT, 1, REPLENISH_LOCK_KEY, token)
      } catch {
        // 锁 TTL 会兜底释放
      }
    }
  }

  private async generateAndStore(difficulty: string): Promise<void> {
    if (!this.trie) return
    const generated = generateGrid(difficulty, this.dictWords, this.trie)
    const entity = this.repo.create({
      id: uuidv4(),
      size: generated.size,
      difficulty,
      grid: generated.grid,
      targetWords: generated.targetWords,
      potentialCount: generated.potentialCount,
      potentialWords: generated.potentialWords,
      status: 'available',
    })
    await this.repo.save(entity)
    await this.redis.rpush(`grid_pool:${difficulty}`, entity.id)
  }
}
