import { Injectable, Logger } from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import { DataSource, Repository } from 'typeorm'
import { SensitiveWordEntity } from '../../sensitive-word/sensitive-word.entity'
import { SensitiveWordService } from '../../sensitive-word/sensitive-word.service'
import { AdminAuditService } from '../audit/admin-audit.service'
import { adminErrors } from '../common/admin-exception'
import {
  escapeLike,
  normalizeQueryText,
  toPageResult,
  type AdminPageResult,
} from '../common/pagination.dto'
import type { AdminPrincipal } from '../common/admin-principal'
import type { AdminRequestAuditMeta } from '../common/request-meta'
import type {
  AdminSensitiveWordQueryDto,
  CreateSensitiveWordDto,
  UpdateSensitiveWordDto,
} from './dto/admin-sensitive-word.dto'

export interface SensitiveWordView {
  id: number
  word: string
  category: string
  enabled: boolean
  note: string | null
  createdBy: number | null
  createdAt: Date
  updatedAt: Date
}

function isUniqueViolation(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  return (error as { code?: unknown }).code === '23505'
}

function toView(entity: SensitiveWordEntity): SensitiveWordView {
  return {
    id: Number(entity.id),
    word: entity.word,
    category: entity.category,
    enabled: entity.enabled,
    note: entity.note,
    createdBy: entity.createdBy === null ? null : Number(entity.createdBy),
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
  }
}

/** 敏感词管理：业务写入与审计同事务，提交后再热刷新内存索引（技术设计 §8.3） */
@Injectable()
export class AdminSensitiveWordService {
  private readonly logger = new Logger(AdminSensitiveWordService.name)

  constructor(
    @InjectRepository(SensitiveWordEntity)
    private readonly repo: Repository<SensitiveWordEntity>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly sensitiveWordService: SensitiveWordService,
    private readonly auditService: AdminAuditService,
  ) {}

  async list(
    query: AdminSensitiveWordQueryDto,
  ): Promise<AdminPageResult<SensitiveWordView>> {
    const page = query.page ?? 1
    const pageSize = query.pageSize ?? 20
    const qb = this.repo.createQueryBuilder('s')
    const q = normalizeQueryText(query.q)
    if (q) {
      qb.andWhere(`s.word ILIKE :q ESCAPE '!'`, { q: `%${escapeLike(q)}%` })
    }
    if (query.enabled !== undefined) {
      qb.andWhere('s.enabled = :enabled', { enabled: query.enabled })
    }
    const [rows, total] = await qb
      .orderBy('s.createdAt', 'DESC')
      .addOrderBy('s.id', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getManyAndCount()
    return toPageResult(rows.map(toView), total, page, pageSize)
  }

  async create(
    dto: CreateSensitiveWordDto,
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<SensitiveWordView> {
    const word = dto.word.trim()
    if (word.length === 0) {
      throw adminErrors.invalidInput('敏感词不能为空')
    }
    const existing = await this.repo.findOne({ where: { word } })
    if (existing) throw adminErrors.sensitiveWordExists()

    let saved: SensitiveWordEntity
    try {
      saved = await this.dataSource.transaction(async (manager) => {
        const repo = manager.getRepository(SensitiveWordEntity)
        const created = await repo.save(
          repo.create({
            word,
            category: dto.category,
            enabled: true,
            note: dto.note?.trim() || null,
            createdBy: principal.id,
          }),
        )
        await this.auditService.log(manager, {
          adminId: principal.id,
          actorName: principal.username,
          action: 'sensitive_word.create',
          targetType: 'sensitive_word',
          targetId: String(created.id),
          after: {
            word: created.word,
            category: created.category,
            enabled: created.enabled,
            note: created.note,
          },
          ip: meta.ip,
          userAgent: meta.userAgent,
        })
        return created
      })
    } catch (error) {
      if (isUniqueViolation(error)) throw adminErrors.sensitiveWordExists()
      throw error
    }

    await this.refreshIndexAfterCommit()
    return toView(saved)
  }

  async update(
    id: number,
    dto: UpdateSensitiveWordDto,
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<SensitiveWordView> {
    const outcome = await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(SensitiveWordEntity)
      const entity = await repo.findOne({ where: { id } })
      if (!entity) throw adminErrors.sensitiveWordNotFound()

      const note = dto.note === undefined ? undefined : dto.note.trim() || null
      const hasChange =
        (dto.category !== undefined && dto.category !== entity.category) ||
        (note !== undefined && note !== entity.note) ||
        (dto.enabled !== undefined && dto.enabled !== entity.enabled)
      if (!hasChange) return { view: toView(entity), changed: false }

      const before = {
        category: entity.category,
        enabled: entity.enabled,
        note: entity.note,
      }
      const enableToggled =
        dto.enabled !== undefined && dto.enabled !== entity.enabled
      if (dto.category !== undefined) entity.category = dto.category
      if (note !== undefined) entity.note = note
      if (dto.enabled !== undefined) entity.enabled = dto.enabled
      await repo.save(entity)

      const onlyToggle =
        enableToggled && dto.category === undefined && note === undefined
      let action = 'sensitive_word.update'
      if (onlyToggle) {
        action = entity.enabled
          ? 'sensitive_word.enable'
          : 'sensitive_word.disable'
      }
      await this.auditService.log(manager, {
        adminId: principal.id,
        actorName: principal.username,
        action,
        targetType: 'sensitive_word',
        targetId: String(entity.id),
        before,
        after: {
          category: entity.category,
          enabled: entity.enabled,
          note: entity.note,
        },
        ip: meta.ip,
        userAgent: meta.userAgent,
      })
      return { view: toView(entity), changed: true }
    })

    if (outcome.changed) await this.refreshIndexAfterCommit()
    return outcome.view
  }

  async remove(
    id: number,
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<{ ok: true }> {
    await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(SensitiveWordEntity)
      const entity = await repo.findOne({ where: { id } })
      if (!entity) throw adminErrors.sensitiveWordNotFound()
      await repo.delete(entity.id)
      await this.auditService.log(manager, {
        adminId: principal.id,
        actorName: principal.username,
        action: 'sensitive_word.delete',
        targetType: 'sensitive_word',
        targetId: String(entity.id),
        before: {
          word: entity.word,
          category: entity.category,
          enabled: entity.enabled,
          note: entity.note,
        },
        ip: meta.ip,
        userAgent: meta.userAgent,
      })
    })
    await this.refreshIndexAfterCommit()
    return { ok: true }
  }

  /** 手动重建：失败必须上抛，避免「假成功」审计 */
  async refresh(
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<{ ok: true; words: number }> {
    const words = await this.sensitiveWordService.refresh()
    await this.auditService.log(null, {
      adminId: principal.id,
      actorName: principal.username,
      action: 'sensitive_word.refresh',
      targetType: 'sensitive_word',
      after: { words },
      ip: meta.ip,
      userAgent: meta.userAgent,
    })
    return { ok: true, words }
  }

  /**
   * 写操作已提交，索引刷新失败不回滚 DB；
   * 记录错误并由超级管理员手动重建（多实例刷新留 P1）。
   */
  private async refreshIndexAfterCommit(): Promise<void> {
    try {
      await this.sensitiveWordService.refresh()
    } catch (error) {
      this.logger.error(
        `sensitive word refresh after write failed: ${(error as Error).message}`,
      )
    }
  }
}
