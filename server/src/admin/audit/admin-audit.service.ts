import { Injectable } from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import { DataSource, EntityManager, Repository } from 'typeorm'
import { AdminAuditEntity } from './admin-audit.entity'
import { cstDateRange } from '../common/admin-time'
import {
  AdminPageQueryDto,
  normalizeQueryText,
  toPageResult,
  type AdminPageResult,
} from '../common/pagination.dto'

export interface AdminAuditEntry {
  adminId: number | null
  actorName: string
  action: string
  targetType?: string | null
  targetId?: string | null
  before?: Record<string, unknown> | null
  after?: Record<string, unknown> | null
  note?: string | null
  ip?: string | null
  userAgent?: string | null
}

export interface AdminAuditListQuery extends AdminPageQueryDto {
  adminId?: number
  action?: string
  targetType?: string
  targetId?: string
  dateFrom?: string
  dateTo?: string
}

export interface AdminAuditView {
  id: number
  adminId: number | null
  actorName: string
  action: string
  targetType: string | null
  targetId: string | null
  before: Record<string, unknown> | null
  after: Record<string, unknown> | null
  note: string | null
  ip: string | null
  userAgent: string | null
  createdAt: Date
}

const SENSITIVE_KEY_RE =
  /(password|passwd|pwd|pass|token|secret|hash|credential|cookie|session|auth|idcard|openid)/i
const PHONE_RE = /(?<!\d)(1\d{2})[\s-]?\d{4}[\s-]?(\d{4})(?!\d)/g
const EMAIL_RE = /([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*(@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/g
const MOBILE_VALUE_RE = /^1\d{10}$/
const MAX_STRING_LENGTH = 500
const MAX_DEPTH = 5

/** 审计载荷脱敏：丢弃凭据字段、手机号中间四位；不做字段值猜测 */
export function redactAuditValue(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return null
  if (depth > MAX_DEPTH) return '[truncated]'
  if (typeof value === 'string') {
    return value
      .replace(PHONE_RE, '$1****$2')
      .replace(EMAIL_RE, '$1***$2')
      .slice(0, MAX_STRING_LENGTH)
  }
  if (typeof value === 'number') {
    const text = String(value)
    // 数值型手机号同样脱敏，避免新增埋点直接写数字
    if (MOBILE_VALUE_RE.test(text)) {
      return `${text.slice(0, 3)}****${text.slice(7)}`
    }
    return value
  }
  if (typeof value === 'boolean') return value
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => redactAuditValue(item, depth + 1))
  }
  if (typeof value === 'object') {
    const result: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_RE.test(key)) {
        result[key] = '[redacted]'
        continue
      }
      result[key] = redactAuditValue(item, depth + 1)
    }
    return result
  }
  return '[unsupported]'
}

export function redactAuditPayload(
  payload: Record<string, unknown> | null | undefined,
): Record<string, unknown> | null {
  if (!payload) return null
  const redacted = redactAuditValue(payload)
  return redacted && typeof redacted === 'object' && !Array.isArray(redacted)
    ? (redacted as Record<string, unknown>)
    : null
}

@Injectable()
export class AdminAuditService {
  constructor(
    @InjectRepository(AdminAuditEntity)
    private readonly repo: Repository<AdminAuditEntity>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
  ) {}

  /**
   * 写入审计：传入事务 manager 时与业务状态变更同事务；
   * 登录失败等无业务事务场景传 null，直接落库。
   */
  async log(manager: EntityManager | null, entry: AdminAuditEntry): Promise<void> {
    const before = redactAuditPayload(entry.before)
    const after = redactAuditPayload(entry.after)
    const params: unknown[] = [
      entry.adminId,
      entry.actorName.slice(0, 32),
      entry.action.slice(0, 64),
      entry.targetType ? entry.targetType.slice(0, 32) : null,
      entry.targetId ? entry.targetId.slice(0, 64) : null,
      before ? JSON.stringify(before) : null,
      after ? JSON.stringify(after) : null,
      entry.note ? entry.note.slice(0, 255) : null,
      entry.ip ? entry.ip.slice(0, 64) : null,
      entry.userAgent ? entry.userAgent.slice(0, 255) : null,
    ]
    const sql = `INSERT INTO admin_audit_logs
        (admin_id, actor_name, action, target_type, target_id, before, after, note, ip, user_agent)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9, $10)`
    if (manager) {
      await manager.query(sql, params)
      return
    }
    await this.dataSource.query(sql, params)
  }

  async list(query: AdminAuditListQuery): Promise<AdminPageResult<AdminAuditView>> {
    const page = query.page ?? 1
    const pageSize = query.pageSize ?? 20
    const qb = this.repo.createQueryBuilder('a')
    if (typeof query.adminId === 'number' && Number.isInteger(query.adminId)) {
      qb.andWhere('a.adminId = :adminId', { adminId: query.adminId })
    }
    const action = normalizeQueryText(query.action)
    if (action) qb.andWhere('a.action = :action', { action })
    const targetType = normalizeQueryText(query.targetType)
    if (targetType) qb.andWhere('a.targetType = :targetType', { targetType })
    const targetId = normalizeQueryText(query.targetId)
    if (targetId) qb.andWhere('a.targetId = :targetId', { targetId })
    const { from, toExclusive } = cstDateRange(query.dateFrom, query.dateTo)
    if (from) qb.andWhere('a.createdAt >= :from', { from })
    if (toExclusive) qb.andWhere('a.createdAt < :to', { to: toExclusive })

    const [rows, total] = await qb
      .orderBy('a.createdAt', 'DESC')
      .addOrderBy('a.id', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getManyAndCount()

    return toPageResult(
      rows.map((row) => ({
        id: Number(row.id),
        adminId: row.adminId === null ? null : Number(row.adminId),
        actorName: row.actorName,
        action: row.action,
        targetType: row.targetType,
        targetId: row.targetId,
        before: redactAuditPayload(row.before),
        after: redactAuditPayload(row.after),
        note: row.note,
        ip: row.ip,
        userAgent: row.userAgent,
        createdAt: row.createdAt,
      })),
      total,
      page,
      pageSize,
    )
  }
}
