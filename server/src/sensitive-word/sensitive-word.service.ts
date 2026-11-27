import { Injectable, Logger, OnModuleInit } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Repository } from 'typeorm'
import { SensitiveWordEntity } from './sensitive-word.entity'

/**
 * 敏感词内存索引（对齐 doc/运营管理端-技术设计.md §8.1）
 * 语义保持迭代9-1 现状：包含匹配 word.includes(blocked)。
 */
@Injectable()
export class SensitiveWordService implements OnModuleInit {
  private readonly logger = new Logger(SensitiveWordService.name)
  private blocked: Set<string> = new Set()

  constructor(
    @InjectRepository(SensitiveWordEntity)
    private readonly repo: Repository<SensitiveWordEntity>,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.refresh()
  }

  /** 重建内存索引；管理端写操作提交后调用 */
  async refresh(): Promise<number> {
    try {
      const rows = await this.repo.find({
        where: { enabled: true },
        select: { word: true },
      })
      this.blocked = new Set(
        rows.map((row) => row.word.trim()).filter((word) => word.length > 0),
      )
      return this.blocked.size
    } catch (error) {
      // 敏感词仅作垃圾内容兜底，不应因单表异常导致整个 API 无法启动；
      // 失败时保留上一次快照（首次启动为空），由运维手工 refresh 恢复。
      this.logger.error(
        `sensitive word refresh failed: ${(error as Error).message}`,
      )
      return this.blocked.size
    }
  }

  /** 命中任意启用中的敏感词即拦截（包含匹配） */
  containsBlocked(word: string): boolean {
    const normalized = typeof word === 'string' ? word.trim() : ''
    if (!normalized) return false
    for (const blocked of this.blocked) {
      if (normalized.includes(blocked)) return true
    }
    return false
  }

  size(): number {
    return this.blocked.size
  }
}
