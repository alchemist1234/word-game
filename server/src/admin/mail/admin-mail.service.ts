import { BadRequestException, Injectable } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource } from 'typeorm'
import { MailMessageEntity, type MailAudience, type MailReward } from '../../mail/mail-message.entity'
import { MailService } from '../../mail/mail.service'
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
  AdminMailQueryDto,
  CreateMailDto,
  MailRewardDto,
  UpdateMailDto,
} from './dto/admin-mail.dto'

export interface AdminMailView {
  id: number
  title: string
  body?: string
  status: string
  audience: MailAudience
  reward: MailReward | null
  scheduledAt: Date | null
  expiresAt: Date | null
  createdBy: number | null
  createdByName: string | null
  deliveryCount: number
  readCount: number
  claimedCount: number
  createdAt: Date
  updatedAt: Date
}

interface MailRow {
  id: string
  title: string
  body?: string
  status: string
  audience: MailAudience
  reward: MailReward | null
  scheduledAt: Date | null
  expiresAt: Date | null
  createdBy: string | null
  createdByName: string | null
  deliveryCount: string | number | null
  readCount: string | number | null
  claimedCount: string | number | null
  createdAt: Date
  updatedAt: Date
}

function toNumber(value: unknown): number {
  if (value === null || value === undefined) return 0
  const parsed = typeof value === 'number' ? value : Number.parseInt(String(value), 10)
  return Number.isFinite(parsed) ? parsed : 0
}

function toView(row: MailRow, withBody: boolean): AdminMailView {
  return {
    id: Number(row.id),
    title: row.title,
    ...(withBody ? { body: row.body } : {}),
    status: row.status,
    audience: row.audience,
    reward: row.reward,
    scheduledAt: row.scheduledAt,
    expiresAt: row.expiresAt,
    createdBy: row.createdBy === null ? null : Number(row.createdBy),
    createdByName: row.createdByName,
    deliveryCount: toNumber(row.deliveryCount),
    readCount: toNumber(row.readCount),
    claimedCount: toNumber(row.claimedCount),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

const MAIL_STATS = `(SELECT COUNT(*)::int FROM mail_deliveries d WHERE d.mail_id = m.id) AS "deliveryCount",
  (SELECT COUNT(*)::int FROM mail_deliveries d WHERE d.mail_id = m.id AND d.read_at IS NOT NULL) AS "readCount",
  (SELECT COUNT(*)::int FROM mail_deliveries d WHERE d.mail_id = m.id AND d.claimed_at IS NOT NULL) AS "claimedCount"`

function normalizeReward(reward: MailRewardDto | undefined): MailReward | null {
  if (!reward) return null
  const result: MailReward = {}
  for (const currency of ['coins', 'diamonds', 'stamina'] as const) {
    const value = reward[currency]
    if (value !== undefined && value > 0) result[currency] = value
  }
  return Object.keys(result).length > 0 ? result : null
}

function assertAudience(
  audienceType: 'all' | 'user',
  userId: number | undefined,
): MailAudience {
  if (audienceType === 'user') {
    if (!userId) {
      throw new BadRequestException({ code: 'MAIL_AUDIENCE_INVALID', message: '请选择收件玩家' })
    }
    return { type: 'user', userId }
  }
  return { type: 'all' }
}

/** 邮件管理与发送（技术设计 §14.5） */
@Injectable()
export class AdminMailService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly mailService: MailService,
    private readonly auditService: AdminAuditService,
  ) {}

  async list(query: AdminMailQueryDto): Promise<AdminPageResult<AdminMailView>> {
    const page = query.page ?? 1
    const pageSize = query.pageSize ?? 20
    const params: unknown[] = []
    const conditions: string[] = []
    if (query.status) {
      params.push(query.status)
      conditions.push(`m.status = $${params.length}`)
    }
    const q = normalizeQueryText(query.q)
    if (q) {
      params.push(`%${escapeLike(q)}%`)
      conditions.push(`m.title ILIKE $${params.length} ESCAPE '!'`)
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''
    const rows = await this.dataSource.query<MailRow[]>(
      `SELECT m.id, m.title, m.status, m.audience, m.reward,
              m.scheduled_at AS "scheduledAt", m.expires_at AS "expiresAt",
              m.created_by AS "createdBy", c.username AS "createdByName",
              ${MAIL_STATS},
              m.created_at AS "createdAt", m.updated_at AS "updatedAt"
       FROM mail_messages m
       LEFT JOIN admin_users c ON c.id = m.created_by
       ${where}
       ORDER BY m.created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, pageSize, (page - 1) * pageSize],
    )
    const totalRows = await this.dataSource.query<Array<{ total: string | number }>>(
      `SELECT COUNT(*)::int AS total FROM mail_messages m ${where}`,
      params,
    )
    return toPageResult(
      rows.map((row) => toView(row, false)),
      toNumber(totalRows[0]?.total),
      page,
      pageSize,
    )
  }

  async detail(id: number): Promise<AdminMailView> {
    const rows = await this.dataSource.query<MailRow[]>(
      `SELECT m.id, m.title, m.body, m.status, m.audience, m.reward,
              m.scheduled_at AS "scheduledAt", m.expires_at AS "expiresAt",
              m.created_by AS "createdBy", c.username AS "createdByName",
              ${MAIL_STATS},
              m.created_at AS "createdAt", m.updated_at AS "updatedAt"
       FROM mail_messages m
       LEFT JOIN admin_users c ON c.id = m.created_by
       WHERE m.id = $1`,
      [id],
    )
    const row = rows[0]
    if (!row) throw adminErrors.mailNotFound()
    return toView(row, true)
  }

  async create(
    dto: CreateMailDto,
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<AdminMailView> {
    const audience = assertAudience(dto.audienceType, dto.userId)
    if (audience.type === 'user') {
      await this.requireUser(audience.userId)
    }
    const scheduledAt = dto.scheduledAt ? new Date(dto.scheduledAt) : null
    const status = scheduledAt && scheduledAt.getTime() > Date.now() ? 'scheduled' : 'draft'
    const repo = this.dataSource.getRepository(MailMessageEntity)
    const saved = await repo.save(
      repo.create({
        title: dto.title.trim(),
        body: dto.body.trim(),
        audience,
        reward: normalizeReward(dto.reward),
        status,
        scheduledAt,
        expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
        createdBy: principal.id,
        senderId: principal.id,
      }),
    )
    await this.auditService.log(null, {
      adminId: principal.id,
      actorName: principal.username,
      action: 'mail.create',
      targetType: 'mail',
      targetId: String(saved.id),
      after: {
        title: saved.title,
        audience,
        status: saved.status,
        reward: saved.reward,
      },
      ip: meta.ip,
      userAgent: meta.userAgent,
    })
    return this.detail(Number(saved.id))
  }

  async update(
    id: number,
    dto: UpdateMailDto,
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<AdminMailView> {
    const repo = this.dataSource.getRepository(MailMessageEntity)
    const mail = await repo.findOne({ where: { id } })
    if (!mail) throw adminErrors.mailNotFound()
    if (mail.status !== 'draft' && mail.status !== 'scheduled') {
      throw adminErrors.mailNotEditable()
    }
    const before = {
      title: mail.title,
      audience: mail.audience,
      status: mail.status,
      reward: mail.reward,
    }
    if (dto.title !== undefined) mail.title = dto.title.trim()
    if (dto.body !== undefined) mail.body = dto.body.trim()
    if (dto.audienceType !== undefined) {
      mail.audience = assertAudience(dto.audienceType, dto.userId)
      if (mail.audience.type === 'user') await this.requireUser(mail.audience.userId)
    }
    if (dto.reward !== undefined) mail.reward = normalizeReward(dto.reward)
    if (dto.expiresAt !== undefined) {
      mail.expiresAt = dto.expiresAt ? new Date(dto.expiresAt) : null
    }
    if (dto.scheduledAt !== undefined) {
      mail.scheduledAt = dto.scheduledAt ? new Date(dto.scheduledAt) : null
      mail.status =
        mail.scheduledAt && mail.scheduledAt.getTime() > Date.now()
          ? 'scheduled'
          : 'draft'
    }
    await repo.save(mail)
    await this.auditService.log(null, {
      adminId: principal.id,
      actorName: principal.username,
      action: 'mail.update',
      targetType: 'mail',
      targetId: String(id),
      before,
      after: {
        title: mail.title,
        audience: mail.audience,
        status: mail.status,
        reward: mail.reward,
      },
      ip: meta.ip,
      userAgent: meta.userAgent,
    })
    return this.detail(id)
  }

  async send(
    id: number,
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<AdminMailView> {
    const count = await this.mailService.dispatch(id)
    await this.auditService.log(null, {
      adminId: principal.id,
      actorName: principal.username,
      action: 'mail.send',
      targetType: 'mail',
      targetId: String(id),
      after: { deliveryCount: count },
      ip: meta.ip,
      userAgent: meta.userAgent,
    })
    return this.detail(id)
  }

  async cancel(
    id: number,
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<AdminMailView> {
    const repo = this.dataSource.getRepository(MailMessageEntity)
    const mail = await repo.findOne({ where: { id } })
    if (!mail) throw adminErrors.mailNotFound()
    if (mail.status === 'sent') {
      throw adminErrors.mailNotEditable()
    }
    if (mail.status !== 'cancelled') {
      mail.status = 'cancelled'
      await repo.save(mail)
      await this.auditService.log(null, {
        adminId: principal.id,
        actorName: principal.username,
        action: 'mail.cancel',
        targetType: 'mail',
        targetId: String(id),
        before: { status: mail.status },
        after: { status: 'cancelled' },
        ip: meta.ip,
        userAgent: meta.userAgent,
      })
    }
    return this.detail(id)
  }

  private async requireUser(userId: number): Promise<void> {
    const rows = await this.dataSource.query<Array<{ id: string }>>(
      `SELECT id FROM users WHERE id = $1`,
      [userId],
    )
    if (rows.length === 0) {
      throw new BadRequestException({ code: 'USER_NOT_FOUND', message: '收件玩家不存在' })
    }
  }
}
