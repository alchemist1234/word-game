import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Repository } from 'typeorm'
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

/** 敏感词管理：写库后热刷新内存索引（技术设计 §8.3） */
@Injectable()
export class AdminSensitiveWordService {
  constructor(
    @InjectRepository(SensitiveWordEntity)
    private readonly repo: Repository<SensitiveWordEntity>,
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
    const entity = this.repo.create({
      word,
      category: dto.category,
      enabled: true,
      note: dto.note?.trim() ?? null,
      createdBy: principal.id,
    })
    let saved: SensitiveWordEntity
    try {
      saved = await this.repo.save(entity)
    } catch (error) {
      if (isUniqueViolation(error)) throw adminErrors.sensitiveWordExists()
      throw error
    }
    await this.sensitiveWordService.refresh()
    await this.auditService.log(null, {
      adminId: principal.id,
      actorName: principal.username,
      action: 'sensitive_word.create',
      targetType: 'sensitive_word',
      targetId: String(saved.id),
      after: {
        word: saved.word,
        category: saved.category,
        enabled: saved.enabled,
        note: saved.note,
      },
      ip: meta.ip,
      userAgent: meta.userAgent,
    })
    return toView(saved)
  }

  async update(
    id: number,
    dto: UpdateSensitiveWordDto,
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<SensitiveWordView> {
    const entity = await this.requireWord(id)
    const before = {
      category: entity.category,
      enabled: entity.enabled,
      note: entity.note,
    }
    const enableToggled =
      dto.enabled !== undefined && dto.enabled !== entity.enabled
    if (dto.category !== undefined) entity.category = dto.category
    if (dto.note !== undefined) entity.note = dto.note.trim() || null
    if (dto.enabled !== undefined) entity.enabled = dto.enabled
    await this.repo.save(entity)
    await this.sensitiveWordService.refresh()

    const onlyToggle = enableToggled && dto.category === undefined && dto.note === undefined
    const action = onlyToggle
      ? entity.enabled
        ? 'sensitive_word.enable'
        : 'sensitive_word.disable'
      : 'sensitive_word.update'
    await this.auditService.log(null, {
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
    return toView(entity)
  }

  async remove(
    id: number,
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<{ ok: true }> {
    const entity = await this.requireWord(id)
    await this.repo.delete(entity.id)
    await this.sensitiveWordService.refresh()
    await this.auditService.log(null, {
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
    return { ok: true }
  }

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

  private async requireWord(id: number): Promise<SensitiveWordEntity> {
    const entity = await this.repo.findOne({ where: { id } })
    if (!entity) throw adminErrors.sensitiveWordNotFound()
    return entity
  }
}
