import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common'
import { Cron } from '@nestjs/schedule'
import { InjectRepository } from '@nestjs/typeorm'
import { Repository } from 'typeorm'
import Redis from 'ioredis'
import { v4 as uuidv4 } from 'uuid'
import { GridPoolEntity } from './grid-pool.entity'
import { DictionaryService } from '../dictionary/dictionary.service'
import { generateGrid } from '../grid-gen/grid-gen'
import { REDIS_TOKEN } from '../common/redis.module'

const POOL_THRESHOLD = 20
const REPLENISH_LOCK_KEY = 'grid_pool_replenish_lock'
const REPLENISH_LOCK_TTL_SECONDS = 180
const REPLENISH_LOCK_RENEW_MS = 60_000
const REPLENISH_DEBOUNCE_MS = 30_000
const POOL_VERSION_KEY = 'grid_pool:version'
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
export class GridPoolService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(GridPoolService.name)
  private replenishing: Promise<void> | null = null
  private lastTriggerAt = 0
  private offDictionaryUpdated: (() => void) | null = null

  constructor(
    @InjectRepository(GridPoolEntity)
    private readonly repo: Repository<GridPoolEntity>,
    private readonly dictionaryService: DictionaryService,
    @Inject(REDIS_TOKEN) private readonly redis: Redis,
  ) {}

  async onModuleInit(): Promise<void> {
    // 预热词库（失败由 DictionaryService 兜底），随后后台生成网格
    await this.dictionaryService.loadAll()
    // 启动时记录池对应的词库版本；首次部署/重启不清空已有网格池。
    const version = await this.dictionaryService.currentVersion()
    await this.redis.set(POOL_VERSION_KEY, String(version), 'NX')
    // 管理端手动重建词库时立即重建；增量词条（审核通过）由定时对账处理。
    this.offDictionaryUpdated = this.dictionaryService.onUpdated(
      (updatedVersion, immediatePoolRebuild) => {
        if (!immediatePoolRebuild) return
        this.logger.log(
          `收到词库版本 ${updatedVersion} 的网格池重建请求`,
        )
        void this.rebuildAfterDictionaryUpdate()
      },
    )
    // 启动时后台预热，避免 60 张网格生成阻塞 Nest 启动。
    this.triggerReplenish('startup', true)
  }

  onModuleDestroy(): void {
    this.offDictionaryUpdated?.()
    this.offDictionaryUpdated = null
  }

  /** 取一张可用网格（LPOP Redis，标记 PG used） */
  async acquire(difficulty: string): Promise<GridPoolEntity | null> {
    // 重建池时可能删除刚被 LPOP 出来的 ID，跳过失效项继续取下一张。
    for (let attempt = 0; attempt < 10; attempt++) {
      const id = await this.redis.lpop(`grid_pool:${difficulty}`)
      if (!id) {
        this.triggerReplenish('acquire')
        return null
      }
      const grid = await this.repo.findOne({
        where: { id, status: 'available' },
      })
      if (!grid) continue
      const updated = await this.repo.update(
        { id, status: 'available' },
        { status: 'used' },
      )
      if (!updated.affected) continue
      grid.status = 'used'
      return grid
    }
    this.triggerReplenish('acquire')
    return null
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
      this.logger.debug(
        'grid pool replenish skipped: lock held by another instance',
      )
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
      // 词库版本对账：管理端刷新/新增词条后，清掉旧快照网格再补新盘。
      // 跑两轮：若补池期间词库又更新（或重建请求被其他实例的锁挡住），
      // 持锁实例在第二轮追上最新版本，不必等下一次 cron。
      for (let pass = 0; pass < 2; pass += 1) {
        if (lockLost) break
        const version = await this.dictionaryService.syncIfStale()
        const poolVersion = await this.redis.get(POOL_VERSION_KEY)
        if (poolVersion !== String(version)) {
          await this.rebuildAvailablePool()
          await this.redis.set(POOL_VERSION_KEY, String(version))
          this.logger.log(
            `词库版本 ${version}，已清空旧可用网格池并按新词库重建`,
          )
        }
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
        const latest = await this.dictionaryService.currentVersion()
        if (lockLost || latest === version) break
        this.logger.log(
          `补池期间词库版本 ${version} -> ${latest}，立即重新对账`,
        )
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

  private async rebuildAvailablePool(): Promise<void> {
    await this.repo.delete({ status: 'available' })
    await this.redis.del(...DIFFICULTIES.map((diff) => `grid_pool:${diff}`))
  }

  private async rebuildAfterDictionaryUpdate(): Promise<void> {
    if (this.replenishing) {
      try {
        await this.replenishing
      } catch (error) {
        this.logger.warn(
          `等待当前补池任务失败: ${(error as Error).message}`,
        )
      }
    }
    await this.replenishIfNeeded().catch((error: unknown) => {
      this.logger.warn(
        `词库更新后重建网格池失败: ${(error as Error).message}`,
      )
    })
  }

  private async generateAndStore(difficulty: string): Promise<void> {
    // 每次生成都取当前词库快照，确保管理端重建词库后新网格使用最新词条
    const { words, trie } = await this.dictionaryService.loadAll()
    const generated = generateGrid(difficulty, words, trie)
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
