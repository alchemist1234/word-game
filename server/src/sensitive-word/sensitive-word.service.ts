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
    // 启动期 fail-open：单表异常不应导致整个 API 无法启动
    try {
      await this.refresh()
    } catch (error) {
      this.logger.error(
        `sensitive word initial load failed: ${(error as Error).message}`,
      )
    }
  }

  /** 重建内存索引；失败向上抛，由调用方决定是否降级 */
  async refresh(): Promise<number> {
    const rows = await this.repo.find({
      where: { enabled: true },
      select: { word: true },
    })
    const blocked = new Set(
      rows.map((row) => row.word.trim()).filter((word) => word.length > 0),
    )
    this.blocked = blocked
    return blocked.size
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
}
