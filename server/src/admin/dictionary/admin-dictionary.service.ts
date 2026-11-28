import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Repository } from 'typeorm'
import { DictionaryEntity } from '../../dictionary/dictionary.entity'
import { DictionaryService } from '../../dictionary/dictionary.service'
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
import type { AdminDictionaryQueryDto } from './dto/admin-dictionary.dto'

export interface DictionaryView {
  word: string
  length: number
  rarity: string
  tags: string[]
  meaning: string | null
  frequency: number
}

function toView(entity: DictionaryEntity): DictionaryView {
  return {
    word: entity.word,
    length: entity.length,
    rarity: entity.rarity,
    tags: entity.tags ?? [],
    meaning: entity.meaning,
    frequency: entity.frequency,
  }
}

/** 词库只读查询 + 缓存重建（技术设计 §9） */
@Injectable()
export class AdminDictionaryService {
  constructor(
    @InjectRepository(DictionaryEntity)
    private readonly dictRepo: Repository<DictionaryEntity>,
    private readonly dictionaryService: DictionaryService,
    private readonly auditService: AdminAuditService,
  ) {}

  async list(
    query: AdminDictionaryQueryDto,
  ): Promise<AdminPageResult<DictionaryView>> {
    const page = query.page ?? 1
    const pageSize = query.pageSize ?? 20
    const qb = this.dictRepo.createQueryBuilder('d')
    const q = normalizeQueryText(query.q)
    if (q) {
      qb.andWhere(`d.word ILIKE :q ESCAPE '!'`, { q: `%${escapeLike(q)}%` })
    }
    if (query.rarity) qb.andWhere('d.rarity = :rarity', { rarity: query.rarity })
    const tag = normalizeQueryText(query.tag)
    if (tag) qb.andWhere('d.tags @> :tag::jsonb', { tag: JSON.stringify([tag]) })

    const [rows, total] = await qb
      .orderBy('d.word', 'ASC')
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getManyAndCount()
    return toPageResult(rows.map(toView), total, page, pageSize)
  }

  async detail(rawWord: string): Promise<DictionaryView> {
    const word = typeof rawWord === 'string' ? rawWord.trim() : ''
    if (word.length === 0) throw adminErrors.dictionaryNotFound(String(rawWord))
    const entity = await this.dictRepo.findOne({ where: { word } })
    if (!entity) throw adminErrors.dictionaryNotFound(word)
    return toView(entity)
  }

  async refresh(
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<{ ok: true; words: number; version: number }> {
    const version = await this.dictionaryService.refresh({
      immediatePoolRebuild: true,
    })
    const words = this.dictionaryService.wordCount()
    await this.auditService.log(null, {
      adminId: principal.id,
      actorName: principal.username,
      action: 'dictionary.refresh',
      targetType: 'dictionary',
      after: { words, version, gridPoolRebuild: 'immediate' },
      ip: meta.ip,
      userAgent: meta.userAgent,
    })
    return { ok: true, words, version }
  }
}
