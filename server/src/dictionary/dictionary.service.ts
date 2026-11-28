import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Repository } from 'typeorm'
import Redis from 'ioredis'
import { randomUUID } from 'node:crypto'
import { DictionaryEntity } from './dictionary.entity'
import { Trie } from '../grid-gen/trie'
import type { DictWord, Rarity } from '../grid-gen/types'
import { REDIS_TOKEN } from '../common/redis.module'
import { config } from '../common/config'

export const DICTIONARY_VERSION_KEY = 'dictionary:version'
/** 词库更新广播频道；带 keyPrefix，避免共享 Redis 的不同环境串台 */
const DICTIONARY_UPDATED_CHANNEL = `${config.redis.keyPrefix ?? ''}dictionary:updated`
/** 合并短时间内的多条词库更新广播，避免逐条审核触发多轮全量重载 */
const REMOTE_UPDATE_DEBOUNCE_MS = 1_000

interface DictionaryUpdatedMessage {
  version: number
  origin: string
  immediatePoolRebuild: boolean
}

type DictionaryUpdatedListener = (
  version: number,
  immediatePoolRebuild: boolean,
) => void

@Injectable()
export class DictionaryService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DictionaryService.name)
  private readonly instanceId = randomUUID()
  private readonly listeners = new Set<DictionaryUpdatedListener>()
  private cache = new Map<string, DictWord>()
  private words: DictWord[] = []
  private trie: Trie | null = null
  /** 本实例内存词库对应的共享版本 */
  private loadedVersion = 0
  private subscriber: Redis | null = null
  private syncing: Promise<void> | null = null
  private pendingRemote: DictionaryUpdatedMessage | null = null
  private remoteTimer: NodeJS.Timeout | null = null

  constructor(
    @InjectRepository(DictionaryEntity)
    private readonly repo: Repository<DictionaryEntity>,
    @Inject(REDIS_TOKEN) private readonly redis: Redis,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.loadAll()
    await this.ensureVersion()
    await this.subscribeUpdates()
  }

  async onModuleDestroy(): Promise<void> {
    if (this.remoteTimer) {
      clearTimeout(this.remoteTimer)
      this.remoteTimer = null
    }
    this.pendingRemote = null
    const sub = this.subscriber
    this.subscriber = null
    if (!sub) return
    try {
      await sub.unsubscribe(DICTIONARY_UPDATED_CHANNEL)
    } catch (error) {
      this.logger.warn(`取消词库更新订阅失败: ${(error as Error).message}`)
    }
    sub.disconnect()
  }

  /** 注册词库更新回调；返回取消注册函数 */
  onUpdated(listener: DictionaryUpdatedListener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** 内存查询（同步），O(1) -- 迭代5优化：从 PG 查询改为内存 Map */
  findByWord(word: string): DictWord | null {
    return this.cache.get(word) ?? null
  }

  /** 加载全部词库到内存，构建 Trie（供网格生成）。启动时自动调用，后续从缓存返回 */
  async loadAll(): Promise<{ words: DictWord[]; trie: Trie }> {
    if (this.trie && this.words.length > 0) {
      return { words: this.words, trie: this.trie }
    }
    await this.reload()
    return { words: this.words, trie: this.trie! }
  }

  /**
   * 热刷新：重建内存索引，递增共享版本并广播。
   * immediatePoolRebuild=true 时各实例尽快重建网格池；
   * 词条增量（如审核通过）用默认 false，由网格池定时对账，避免频繁重建。
   */
  async refresh(
    options: { immediatePoolRebuild?: boolean } = {},
  ): Promise<number> {
    await this.reload()
    const version = await this.redis.incr(DICTIONARY_VERSION_KEY)
    this.loadedVersion = version
    const immediatePoolRebuild = options.immediatePoolRebuild === true
    // 先通知本地：网格池重建不依赖广播成功；广播失败只影响其他实例的时效。
    this.notify(version, immediatePoolRebuild)
    // 始终广播：其他实例需要尽快同步内存词库（否则新词按 common 计分）。
    // immediatePoolRebuild=false 时只同步缓存，网格池交给定时对账。
    const message: DictionaryUpdatedMessage = {
      version,
      origin: this.instanceId,
      immediatePoolRebuild,
    }
    try {
      await this.redis.publish(
        DICTIONARY_UPDATED_CHANNEL,
        JSON.stringify(message),
      )
    } catch (error) {
      this.logger.warn(
        `词库版本 ${version} 广播失败，其他实例将由定时对账拉齐: ${(error as Error).message}`,
      )
    }
    return version
  }

  /** 共享词库版本（以 Redis 为准，多实例一致） */
  async currentVersion(): Promise<number> {
    const raw = await this.redis.get(DICTIONARY_VERSION_KEY)
    if (raw === null) return this.ensureVersion()
    const version = Number(raw)
    return Number.isFinite(version) && version > 0 ? version : 1
  }

  /** 共享版本已变化时重载本地缓存（兜底 pub/sub 丢消息） */
  async syncIfStale(): Promise<number> {
    const version = await this.currentVersion()
    if (version !== this.loadedVersion) {
      this.logger.log(
        `词库版本 ${this.loadedVersion} -> ${version}，重载内存词库`,
      )
      await this.reload()
      this.loadedVersion = version
      this.notify(version, false)
    }
    return version
  }

  private async ensureVersion(): Promise<number> {
    const existing = await this.redis.get(DICTIONARY_VERSION_KEY)
    if (existing === null) {
      await this.redis.set(DICTIONARY_VERSION_KEY, '1', 'NX')
      // NX 可能被其他实例抢先写成更高版本，回读避免返回过期值导致版本回退。
      const createdRaw = await this.redis.get(DICTIONARY_VERSION_KEY)
      const created = Number(createdRaw)
      const version = Number.isFinite(created) && created > 0 ? created : 1
      // 版本键丢失时不要掩盖本地缓存已落后的状态；交给 syncIfStale 重载。
      if (this.loadedVersion === 0) this.loadedVersion = version
      return version
    }
    const parsed = Number(existing)
    const version = Number.isFinite(parsed) && parsed > 0 ? parsed : 1
    if (this.loadedVersion === 0) this.loadedVersion = version
    return version
  }

  private async subscribeUpdates(): Promise<void> {
    let sub: Redis | null = null
    try {
      sub = this.redis.duplicate()
      this.subscriber = sub
      sub.on('error', (error: Error) => {
        this.logger.warn(`词库更新订阅连接异常: ${error.message}`)
      })
      sub.on('message', (channel: string, payload: string) => {
        if (channel !== DICTIONARY_UPDATED_CHANNEL) return
        const message = this.parseMessage(payload)
        if (!message || message.origin === this.instanceId) return
        this.scheduleRemoteUpdate(message)
      })
      await sub.subscribe(DICTIONARY_UPDATED_CHANNEL)
    } catch (error) {
      sub?.disconnect()
      if (this.subscriber === sub) this.subscriber = null
      this.logger.warn(
        `订阅词库更新失败（依赖定时对账兜底）: ${(error as Error).message}`,
      )
    }
  }

  private parseMessage(payload: string): DictionaryUpdatedMessage | null {
    try {
      const parsed: unknown = JSON.parse(payload)
      if (typeof parsed !== 'object' || parsed === null) return null
      const record = parsed as Record<string, unknown>
      const version = Number(record.version)
      const origin = typeof record.origin === 'string' ? record.origin : ''
      if (!Number.isFinite(version) || version <= 0 || origin.length === 0) {
        return null
      }
      return {
        version,
        origin,
        immediatePoolRebuild: record.immediatePoolRebuild === true,
      }
    } catch (error) {
      this.logger.warn(`忽略无法解析的词库更新消息: ${(error as Error).message}`)
      return null
    }
  }

  private scheduleRemoteUpdate(message: DictionaryUpdatedMessage): void {
    this.pendingRemote = this.mergeRemoteUpdate(this.pendingRemote, message)
    if (this.remoteTimer) return
    this.remoteTimer = setTimeout(() => {
      this.remoteTimer = null
      const pending = this.pendingRemote
      this.pendingRemote = null
      if (!pending) return
      void this.applyRemoteUpdate(pending).catch((error: unknown) => {
        this.logger.warn(
          `同步词库版本 ${pending.version} 失败（依赖定时对账兜底）: ${(error as Error).message}`,
        )
      })
    }, REMOTE_UPDATE_DEBOUNCE_MS)
    this.remoteTimer.unref()
  }

  private mergeRemoteUpdate(
    current: DictionaryUpdatedMessage | null,
    next: DictionaryUpdatedMessage,
  ): DictionaryUpdatedMessage {
    if (!current) return next
    return {
      version: Math.max(current.version, next.version),
      origin: next.origin,
      immediatePoolRebuild:
        current.immediatePoolRebuild || next.immediatePoolRebuild,
    }
  }

  private async applyRemoteUpdate(
    message: DictionaryUpdatedMessage,
  ): Promise<void> {
    if (this.syncing) {
      this.pendingRemote = this.mergeRemoteUpdate(this.pendingRemote, message)
      return this.syncing
    }
    this.syncing = this.drainRemoteUpdates(message).finally(() => {
      this.syncing = null
    })
    return this.syncing
  }

  private async drainRemoteUpdates(
    first: DictionaryUpdatedMessage,
  ): Promise<void> {
    try {
      let current: DictionaryUpdatedMessage | null = first
      while (current) {
        await this.doSync(current)
        current = this.pendingRemote
        this.pendingRemote = null
      }
    } catch (error) {
      // 同步失败时保留已合并的待处理消息，下个防抖周期重试。
      if (this.pendingRemote) this.scheduleRemoteUpdate(this.pendingRemote)
      throw error
    }
  }

  private async doSync(message: DictionaryUpdatedMessage): Promise<void> {
    const latest = await this.currentVersion()
    if (latest !== this.loadedVersion) {
      await this.reload()
      this.loadedVersion = latest
    }
    this.logger.log(`词库已同步至版本 ${this.loadedVersion}`)
    this.notify(this.loadedVersion, message.immediatePoolRebuild)
  }

  private notify(version: number, immediatePoolRebuild: boolean): void {
    for (const listener of this.listeners) {
      try {
        listener(version, immediatePoolRebuild)
      } catch (error) {
        this.logger.warn(`词库更新回调失败: ${(error as Error).message}`)
      }
    }
  }

  /** 当前内存词库条目数（管理端缓存重建回执） */
  wordCount(): number {
    return this.words.length
  }

  private async reload(): Promise<void> {
    const entities = await this.repo.find()
    const trie = new Trie()
    const cache = new Map<string, DictWord>()
    const words: DictWord[] = entities.map((e) => ({
      word: e.word,
      length: e.length,
      frequency: e.frequency,
      rarity: e.rarity as Rarity,
      chars: e.chars,
      meaning: e.meaning ?? undefined,
      tags: e.tags ?? [],
    }))
    for (const w of words) {
      trie.insert(w.word)
      cache.set(w.word, w)
    }
    this.words = words
    this.trie = trie
    this.cache = cache
  }
}
