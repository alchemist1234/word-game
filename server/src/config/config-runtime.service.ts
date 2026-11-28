import { Injectable, Logger, OnModuleInit } from '@nestjs/common'
import { Interval } from '@nestjs/schedule'
import { InjectRepository } from '@nestjs/typeorm'
import { Repository } from 'typeorm'
import { ConfigVersionEntity } from './config-version.entity'
import {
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
    try {
      const rows = await this.repo.find({ where: { status: 'published' } })
      const next = new Map<string, PublishedEntry>()
      for (const row of rows) {
        if (!isConfigNamespace(row.namespace)) continue
        const errors = validateConfigPayload(row.namespace, row.payload)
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
      this.published = next
    } catch (error) {
      this.logger.error(
        `config runtime reload failed, keeping previous snapshot: ${
          (error as Error).message
        }`,
      )
    }
  }

  /** 发布/回滚后刷新单个命名空间；失败保留旧快照（30s 内自动重试） */
  async refreshNamespace(namespace: ConfigNamespace): Promise<void> {
    try {
      const row = await this.repo.findOne({
        where: { namespace, status: 'published' },
      })
      if (!row) {
        this.published.delete(namespace)
        return
      }
      const errors = validateConfigPayload(namespace, row.payload)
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
}
