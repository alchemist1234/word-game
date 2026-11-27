import { Injectable, Logger } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource, EntityManager } from 'typeorm'
import { AdminAuditService } from '../audit/admin-audit.service'
import { DictionaryService } from '../../dictionary/dictionary.service'
import { adminErrors } from '../common/admin-exception'
import { cstDateRange } from '../common/admin-time'
import {
  escapeLike,
  normalizeQueryText,
  toPageResult,
  type AdminPageResult,
} from '../common/pagination.dto'
import type { AdminPrincipal } from '../common/admin-principal'
import type { AdminRequestAuditMeta } from '../common/request-meta'
import type { AdminWordApplyQueryDto } from './dto/admin-word-apply.dto'

const PENDING = 'pending'
const AUTO_MERGED = 'auto_merged'
const APPROVED = 'approved'
const REJECTED = 'rejected'

export interface WordApplyGroupItem {
  word: string
  status: string
  supporters: number
  applicationCount: number
  firstAppliedAt: Date
  lastAppliedAt: Date
  inDictionary: boolean
}

export interface WordApplyApplication {
  id: number
  userId: number
  nickname: string | null
  source: string
  matchSessionId: string | null
  gridSeed: string | null
  gridSnapshot: string[][] | null
  cells: Array<{ row: number; col: number }> | null
  createdAt: Date
}

export interface WordApplyDetail {
  word: string
  status: string
  supporters: number
  applicationCount: number
  dictionary: {
    word: string
    length: number
    rarity: string
    tags: string[]
    meaning: string | null
    frequency: number
  } | null
  applications: WordApplyApplication[]
  reviewedBy: number | null
  reviewedAt: Date | null
  reviewNote: string | null
}

export interface WordApplyReviewResult {
  word: string
  status: string
  dictionaryCreated: boolean
  dictionaryDeleted: boolean
  refreshWarning: boolean
  idempotent: boolean
}

interface GroupRow {
  word: string
  status: string
  applicationCount: string
  supporters: string
  firstAppliedAt: Date
  lastAppliedAt: Date
  inDictionary: boolean
}

interface CountRow {
  total: string
}

interface LockedRow {
  id: number
  status: string
}

interface ApplicationRow {
  id: number
  status: string
  userId: string | number
  nickname: string | null
  source: string
  matchSessionId: string | null
  gridSeed: string | null
  gridSnapshot: string[][] | null
  cells: Array<{ row: number; col: number }> | null
  createdAt: Date
  reviewedBy: string | number | null
  reviewedAt: Date | null
  reviewNote: string | null
}

interface DictionaryRow {
  word: string
  length: number
  rarity: string
  tags: string[] | null
  meaning: string | null
  frequency: number
}

function toNumber(value: string | number | null | undefined): number {
  if (value === null || value === undefined) return 0
  const parsed = typeof value === 'number' ? value : Number.parseInt(value, 10)
  return Number.isFinite(parsed) ? parsed : 0
}

/** 收词审核：列表按词聚合、详情、通过/驳回事务（技术设计 §7） */
@Injectable()
export class AdminWordApplyService {
  private readonly logger = new Logger(AdminWordApplyService.name)

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly dictionaryService: DictionaryService,
    private readonly auditService: AdminAuditService,
  ) {}

  async list(
    query: AdminWordApplyQueryDto,
  ): Promise<AdminPageResult<WordApplyGroupItem>> {
    const page = query.page ?? 1
    const pageSize = query.pageSize ?? 20
    const params: unknown[] = [query.status ?? PENDING]
    const conditions: string[] = ['a.status = $1']

    const q = normalizeQueryText(query.q)
    if (q) {
      params.push(`%${escapeLike(q)}%`)
      conditions.push(`a.word ILIKE $${params.length} ESCAPE '!'`)
    }
    const { from, toExclusive } = cstDateRange(query.dateFrom, query.dateTo)
    if (from) {
      params.push(from)
      conditions.push(`a.created_at >= $${params.length}`)
    }
    if (toExclusive) {
      params.push(toExclusive)
      conditions.push(`a.created_at < $${params.length}`)
    }
    const where = conditions.join(' AND ')

    const listParams = [...params, pageSize, (page - 1) * pageSize]
    const rows = await this.dataSource.query<GroupRow[]>(
      `SELECT a.word AS "word",
              a.status AS "status",
              COUNT(*)::int AS "applicationCount",
              COUNT(DISTINCT a.user_id)::int AS "supporters",
              MIN(a.created_at) AS "firstAppliedAt",
              MAX(a.created_at) AS "lastAppliedAt",
              (d.word IS NOT NULL) AS "inDictionary"
       FROM word_applies a
       LEFT JOIN dictionary d ON d.word = a.word
       WHERE ${where}
       GROUP BY a.word, a.status, d.word
       ORDER BY MAX(a.created_at) DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      listParams,
    )
    const totalRows = await this.dataSource.query<CountRow[]>(
      `SELECT COUNT(DISTINCT a.word)::int AS "total"
       FROM word_applies a
       WHERE ${where}`,
      params,
    )

    return toPageResult(
      rows.map((row) => ({
        word: row.word,
        status: row.status,
        supporters: toNumber(row.supporters),
        applicationCount: toNumber(row.applicationCount),
        firstAppliedAt: row.firstAppliedAt,
        lastAppliedAt: row.lastAppliedAt,
        inDictionary: row.inDictionary === true,
      })),
      toNumber(totalRows[0]?.total),
      page,
      pageSize,
    )
  }

  async detail(rawWord: string): Promise<WordApplyDetail> {
    const word = this.normalizeWord(rawWord)
    const rows = await this.dataSource.query<ApplicationRow[]>(
      `SELECT a.id AS "id",
              a.user_id AS "userId",
              u.nickname AS "nickname",
              a.source AS "source",
              a.match_session_id AS "matchSessionId",
              a.grid_seed AS "gridSeed",
              a.grid_snapshot AS "gridSnapshot",
              a.cells AS "cells",
              a.created_at AS "createdAt",
              a.reviewed_by AS "reviewedBy",
              a.reviewed_at AS "reviewedAt",
              a.review_note AS "reviewNote",
              a.status AS "status"
       FROM word_applies a
       LEFT JOIN users u ON u.id = a.user_id
       WHERE a.word = $1
       ORDER BY a.created_at ASC`,
      [word],
    )
    if (rows.length === 0) throw adminErrors.wordApplyNotFound(word)

    const dictionaryRows = await this.dataSource.query<DictionaryRow[]>(
      `SELECT word, length, rarity, tags, meaning, frequency
       FROM dictionary WHERE word = $1`,
      [word],
    )
    const dictionary = dictionaryRows[0] ?? null
    const supportersRows = await this.dataSource.query<CountRow[]>(
      `SELECT COUNT(DISTINCT user_id)::int AS "total"
       FROM word_applies WHERE word = $1`,
      [word],
    )
    const latest = rows[rows.length - 1]
    return {
      word,
      status: latest.status,
      supporters: toNumber(supportersRows[0]?.total),
      applicationCount: rows.length,
      dictionary: dictionary
        ? {
            word: dictionary.word,
            length: dictionary.length,
            rarity: dictionary.rarity,
            tags: dictionary.tags ?? [],
            meaning: dictionary.meaning,
            frequency: dictionary.frequency,
          }
        : null,
      applications: rows.map((row) => ({
        id: toNumber(row.id),
        userId: toNumber(row.userId),
        nickname: row.nickname,
        source: row.source,
        matchSessionId: row.matchSessionId,
        gridSeed: row.gridSeed,
        gridSnapshot: row.gridSnapshot,
        cells: row.cells,
        createdAt: row.createdAt,
      })),
      reviewedBy:
        latest.reviewedBy === null || latest.reviewedBy === undefined
          ? null
          : toNumber(latest.reviewedBy),
      reviewedAt: latest.reviewedAt,
      reviewNote: latest.reviewNote,
    }
  }

  async approve(
    rawWord: string,
    note: string | undefined,
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<WordApplyReviewResult> {
    const word = this.normalizeWord(rawWord)
    const outcome = await this.dataSource.transaction(async (manager) => {
      const rows = await this.lockWordRows(manager, word)
      if (rows.length === 0) throw adminErrors.wordApplyNotFound(word)
      const statuses = new Set(rows.map((row) => row.status))
      // 已驳回的词允许被重新申请（新 pending 行）：只审核可审核行，
      // 历史 rejected 行保持原状，避免整词永久卡在待审队列
      const reviewable = rows.filter(
        (row) => row.status === PENDING || row.status === AUTO_MERGED,
      )
      if (reviewable.length === 0) {
        if (statuses.has(APPROVED)) {
          return { changed: false, dictionaryCreated: false }
        }
        if (statuses.has(REJECTED)) {
          throw adminErrors.wordApplyAlreadyRejected()
        }
        throw adminErrors.wordApplyStateConflict()
      }

      const existing = await manager.query<DictionaryRow[]>(
        `SELECT word FROM dictionary WHERE word = $1`,
        [word],
      )
      await manager.query(
        `INSERT INTO dictionary (word, length, frequency, rarity, tags, chars, meaning)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, NULL)
         ON CONFLICT (word) DO NOTHING`,
        [
          word,
          word.length,
          0.02,
          'normal',
          JSON.stringify(['player-suggest']),
          JSON.stringify(word.split('')),
        ],
      )
      await manager.query(
        `UPDATE word_applies
         SET status = $2, reviewed_by = $3, reviewed_at = now(), review_note = $4
         WHERE word = $1 AND status IN ($5, $6)`,
        [word, APPROVED, principal.id, note ?? null, PENDING, AUTO_MERGED],
      )
      await this.auditService.log(manager, {
        adminId: principal.id,
        actorName: principal.username,
        action: 'word_apply.approve',
        targetType: 'word_apply',
        targetId: word,
        before: { status: [...statuses].join(',') },
        after: { status: APPROVED, dictionaryCreated: existing.length === 0 },
        note: note ?? null,
        ip: meta.ip,
        userAgent: meta.userAgent,
      })
      return { changed: true, dictionaryCreated: existing.length === 0 }
    })

    const refreshWarning = outcome.dictionaryCreated
      ? await this.refreshDictionary()
      : false
    return {
      word,
      status: APPROVED,
      dictionaryCreated: outcome.dictionaryCreated,
      dictionaryDeleted: false,
      refreshWarning,
      idempotent: !outcome.changed,
    }
  }

  async reject(
    rawWord: string,
    note: string,
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<WordApplyReviewResult> {
    const word = this.normalizeWord(rawWord)
    const outcome = await this.dataSource.transaction(async (manager) => {
      const rows = await this.lockWordRows(manager, word)
      if (rows.length === 0) throw adminErrors.wordApplyNotFound(word)
      const statuses = new Set(rows.map((row) => row.status))
      const reviewable = rows.filter(
        (row) => row.status === PENDING || row.status === AUTO_MERGED,
      )
      if (reviewable.length === 0) {
        if (statuses.has(APPROVED)) {
          throw adminErrors.wordApplyAlreadyApproved()
        }
        if (statuses.has(REJECTED)) {
          return { changed: false, dictionaryDeleted: false }
        }
        throw adminErrors.wordApplyStateConflict()
      }

      let dictionaryDeleted = false
      if (reviewable.some((row) => row.status === AUTO_MERGED)) {
        // 只删除玩家推荐入库的词条，官方词条保留
        const deleted = await manager.query<Array<{ word: string }>>(
          `DELETE FROM dictionary
           WHERE word = $1 AND tags @> '["player-suggest"]'::jsonb
           RETURNING word`,
          [word],
        )
        dictionaryDeleted = deleted.length > 0
      }
      await manager.query(
        `UPDATE word_applies
         SET status = $2, reviewed_by = $3, reviewed_at = now(), review_note = $4
         WHERE word = $1 AND status IN ($5, $6)`,
        [word, REJECTED, principal.id, note, PENDING, AUTO_MERGED],
      )
      await this.auditService.log(manager, {
        adminId: principal.id,
        actorName: principal.username,
        action: 'word_apply.reject',
        targetType: 'word_apply',
        targetId: word,
        before: { status: [...statuses].join(',') },
        after: { status: REJECTED, dictionaryDeleted },
        note,
        ip: meta.ip,
        userAgent: meta.userAgent,
      })
      return { changed: true, dictionaryDeleted }
    })

    const refreshWarning =
      outcome.changed && outcome.dictionaryDeleted
        ? await this.refreshDictionary()
        : false
    return {
      word,
      status: REJECTED,
      dictionaryCreated: false,
      dictionaryDeleted: outcome.dictionaryDeleted,
      refreshWarning,
      idempotent: !outcome.changed,
    }
  }

  private normalizeWord(rawWord: string): string {
    const word = typeof rawWord === 'string' ? rawWord.trim() : ''
    if (word.length === 0 || word.length > 16) {
      throw adminErrors.wordApplyNotFound(String(rawWord))
    }
    return word
  }

  private async lockWordRows(
    manager: EntityManager,
    word: string,
  ): Promise<LockedRow[]> {
    return manager.query<LockedRow[]>(
      `SELECT id, status FROM word_applies WHERE word = $1 FOR UPDATE`,
      [word],
    )
  }

  /** 缓存刷新失败不回滚已提交的审核结果，由前端提示手动重建 */
  private async refreshDictionary(): Promise<boolean> {
    try {
      await this.dictionaryService.refresh()
      return false
    } catch (error) {
      this.logger.error(
        `dictionary refresh after review failed: ${(error as Error).message}`,
      )
      return true
    }
  }
}
