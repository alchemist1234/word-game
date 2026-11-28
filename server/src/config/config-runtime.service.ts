import { Injectable, Logger, OnModuleInit } from '@nestjs/common'
import { Interval } from '@nestjs/schedule'
import { InjectRepository } from '@nestjs/typeorm'
import { Repository } from 'typeorm'
import { ConfigVersionEntity } from './config-version.entity'
import {
  configChecksum,
  isConfigNamespace,
  validateConfigPayload,
  type ConfigNamespace,
  type ConfigPayload,
} from './config.namespaces'

interface PublishedEntry {
  version: number
  payload: ConfigPayload
  publishedAt: Date | null
}

const PUBLISHED_RELOAD_INTERVAL_MS = 30_000

/**
 * 已发布配置的运行时缓存（技术设计 §15.2）。
 * 启动加载 + 每 30s 重载（多实例最终一致）；发布/回滚后立即刷新本实例。
 * 数据库不可用或载荷校验失败时保留上一次快照，游戏侧继续使用文件默认值。
 */
@Injectable()
export class ConfigRuntimeService implements OnModuleInit {
  private readonly logger = new Logger(ConfigRuntimeService.name)
  private published = new Map<string, PublishedEntry>()
  private reloading = false
  /** 单命名空间刷新时间，用于避免并发 reload 用旧快照覆盖新版本 */
  private lastTargetedRefreshAt = 0

  constructor(
    @InjectRepository(ConfigVersionEntity)
    private readonly repo: Repository<ConfigVersionEntity>,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.reload()
  }

  @Interval(PUBLISHED_RELOAD_INTERVAL_MS)
  async scheduledReload(): Promise<void> {
    await this.reload()
  }

  async reload(): Promise<void> {
    if (this.reloading) return
    this.reloading = true
    const startedAt = Date.now()
    try {
      const rows = await this.repo.find({
        where: { status: 'published' },
        // 若出现多条 published，最大版本最后写入（数据库约束外的兜底）
        order: { version: 'ASC' },
      })
      const next = new Map<string, PublishedEntry>()
      for (const row of rows) {
        if (!isConfigNamespace(row.namespace)) continue
        const errors = this.validateRow(row.namespace, row.payload, row.checksum)
        if (errors.length > 0) {
          this.logger.error(
            `published config ${row.namespace}@${row.version} is invalid, keeping previous: ${errors[0]}`,
          )
          const previous = this.published.get(row.namespace)
          if (previous) next.set(row.namespace, previous)
          continue
        }
        next.set(row.namespace, {
          version: row.version,
          payload: row.payload,
          publishedAt: row.publishedAt,
        })
      }
      // 若查询期间有发布/回滚触发了单命名空间刷新，本次结果可能过期，跳过整体替换
      if (this.lastTargetedRefreshAt > startedAt) return
      this.published = next
    } catch (error) {
      this.logger.error(
        `config runtime reload failed, keeping previous snapshot: ${
          (error as Error).message
        }`,
      )
    } finally {
      this.reloading = false
    }
  }

  /** 发布/回滚后刷新单个命名空间；失败保留旧快照（30s 内自动重试） */
  async refreshNamespace(namespace: ConfigNamespace): Promise<void> {
    this.lastTargetedRefreshAt = Date.now()
    try {
      const row = await this.repo.findOne({
        where: { namespace, status: 'published' },
      })
      if (!row) {
        this.published.delete(namespace)
        return
      }
      const errors = this.validateRow(namespace, row.payload, row.checksum)
      if (errors.length > 0) {
        this.logger.error(
          `published config ${namespace}@${row.version} is invalid: ${errors[0]}`,
        )
        return
      }
      this.published.set(namespace, {
        version: row.version,
        payload: row.payload,
        publishedAt: row.publishedAt,
      })
    } catch (error) {
      this.logger.error(
        `config runtime refresh failed for ${namespace}: ${
          (error as Error).message
        }`,
      )
    }
  }

  /** 运行时读取；未发布时回退到调用方提供的文件默认值 */
  get<T>(namespace: ConfigNamespace, fallback: T): T {
    const entry = this.published.get(namespace)
    return entry ? (entry.payload as unknown as T) : fallback
  }

  currentVersion(namespace: ConfigNamespace): number | null {
    return this.published.get(namespace)?.version ?? null
  }

  /** 结构校验 + checksum 校验（防止直接改库导致的结构合法但内容被篡改） */
  private validateRow(
    namespace: ConfigNamespace,
    payload: ConfigPayload,
    checksum: string,
  ): string[] {
    const errors = validateConfigPayload(namespace, payload)
    if (errors.length === 0 && configChecksum(payload) !== checksum) {
      errors.push('payload 与 checksum 不一致（可能被直接改库）')
    }
    return errors
  }
}
