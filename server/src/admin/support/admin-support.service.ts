import { Injectable } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource, EntityManager } from 'typeorm'
import { ReportEntity } from '../../support/report.entity'
import { SupportTicketEntity } from '../../support/support-ticket.entity'
import { TicketMessageEntity } from '../../support/ticket-message.entity'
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
  AdminReportQueryDto,
  AdminTicketQueryDto,
  AdminTicketReplyDto,
  ResolveReportDto,
} from './dto/admin-support.dto'

export interface AdminReportView {
  id: number
  reporterId: number
  reporterName: string | null
  targetType: string
  targetId: string
  reason: string
  status: string
  priority: string
  assigneeId: number | null
  assigneeName: string | null
  createdAt: Date
  resolvedAt: Date | null
}

export interface AdminReportDetail extends AdminReportView {
  detail: string | null
  evidence: Record<string, unknown> | null
  resolutionNote: string | null
  resolvedBy: number | null
  resolvedByName: string | null
}

export interface AdminTicketView {
  id: number
  userId: number
  userName: string | null
  subject: string
  category: string
  status: string
  priority: string
  assigneeId: number | null
  assigneeName: string | null
  lastMessage: string | null
  messageCount: number
  createdAt: Date
  updatedAt: Date
  closedAt: Date | null
}

export interface AdminTicketMessageView {
  id: number
  senderType: string
  senderName: string | null
  content: string
  internal: boolean
  attachments: unknown[]
  createdAt: Date
}

export interface AdminTicketDetail extends AdminTicketView {
  userPhoneMasked: string | null
  messages: AdminTicketMessageView[]
}

interface ReportRow {
  id: string
  reporterId: string | null
  reporterName: string | null
  targetType: string
  targetId: string
  reason: string
  status: string
  priority: string
  assigneeId: string | null
  assigneeName: string | null
  createdAt: Date
  resolvedAt: Date | null
}

interface ReportDetailRow extends ReportRow {
  detail: string | null
  evidence: Record<string, unknown> | null
  resolutionNote: string | null
  resolvedBy: string | null
  resolvedByName: string | null
}

interface TicketRow {
  id: string
  userId: string
  userName: string | null
  subject: string
  category: string
  status: string
  priority: string
  assigneeId: string | null
  assigneeName: string | null
  lastMessage: string | null
  messageCount: string | number | null
  createdAt: Date
  updatedAt: Date
  closedAt: Date | null
  userPhone?: string | null
}

interface TicketMessageRow {
  id: string
  senderType: string
  senderName: string | null
  content: string
  internal: boolean
  attachments: unknown[]
  createdAt: Date
}

interface CountRow {
  total: string | number
}

function toNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null
  const parsed = typeof value === 'number' ? value : Number.parseInt(String(value), 10)
  return Number.isFinite(parsed) ? parsed : null
}

function maskPhone(phone: string | null | undefined): string | null {
  if (!phone) return null
  const digits = phone.replace(/\s/g, '')
  if (digits.length < 7) return '***'
  return `${digits.slice(0, 3)}****${digits.slice(-4)}`
}

function reportRow(row: ReportRow): AdminReportView {
  return {
    id: Number(row.id),
    reporterId: toNumber(row.reporterId) ?? 0,
    reporterName: row.reporterName,
    targetType: row.targetType,
    targetId: row.targetId,
    reason: row.reason,
    status: row.status,
    priority: row.priority,
    assigneeId: toNumber(row.assigneeId),
    assigneeName: row.assigneeName,
    createdAt: row.createdAt,
    resolvedAt: row.resolvedAt,
  }
}

function ticketRow(row: TicketRow): AdminTicketView {
  return {
    id: Number(row.id),
    userId: toNumber(row.userId) ?? 0,
    userName: row.userName,
    subject: row.subject,
    category: row.category,
    status: row.status,
    priority: row.priority,
    assigneeId: toNumber(row.assigneeId),
    assigneeName: row.assigneeName,
    lastMessage: row.lastMessage ?? null,
    messageCount: toNumber(row.messageCount) ?? 0,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    closedAt: row.closedAt,
  }
}

/** 举报 / 工单处理（技术设计 §16.2）。处罚类动作留给 P1 用户限制能力。 */
@Injectable()
export class AdminSupportService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly auditService: AdminAuditService,
  ) {}

  async listReports(
    query: AdminReportQueryDto,
  ): Promise<AdminPageResult<AdminReportView>> {
    const page = query.page ?? 1
    const pageSize = query.pageSize ?? 20
    const params: unknown[] = []
    const conditions: string[] = []
    if (query.status) {
      params.push(query.status)
      conditions.push(`r.status = $${params.length}`)
    }
    if (query.targetType) {
      params.push(query.targetType)
      conditions.push(`r.target_type = $${params.length}`)
    }
    if (query.priority) {
      params.push(query.priority)
      conditions.push(`r.priority = $${params.length}`)
    }
    const q = normalizeQueryText(query.q)
    if (q) {
      params.push(`%${escapeLike(q)}%`)
      conditions.push(`r.target_id ILIKE $${params.length} ESCAPE '!'`)
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''
    const listParams = [...params, pageSize, (page - 1) * pageSize]
    const rows = await this.dataSource.query<ReportRow[]>(
      `SELECT r.id, r.reporter_id AS "reporterId", u.nickname AS "reporterName",
              r.target_type AS "targetType", r.target_id AS "targetId",
              r.reason, r.status, r.priority,
              r.assignee_id AS "assigneeId", a.username AS "assigneeName",
              r.created_at AS "createdAt", r.resolved_at AS "resolvedAt"
       FROM reports r
       LEFT JOIN users u ON u.id = r.reporter_id
       LEFT JOIN admin_users a ON a.id = r.assignee_id
       ${where}
       ORDER BY CASE WHEN r.status IN ('pending', 'processing') THEN 0 ELSE 1 END,
                r.created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      listParams,
    )
    const totalRows = await this.dataSource.query<CountRow[]>(
      `SELECT COUNT(*)::int AS total FROM reports r ${where}`,
      params,
    )
    return toPageResult(
      rows.map(reportRow),
      toNumber(totalRows[0]?.total) ?? 0,
      page,
      pageSize,
    )
  }

  async getReport(id: number): Promise<AdminReportDetail> {
    const rows = await this.dataSource.query<ReportDetailRow[]>(
      `SELECT r.id, r.reporter_id AS "reporterId", u.nickname AS "reporterName",
              r.target_type AS "targetType", r.target_id AS "targetId",
              r.reason, r.detail, r.evidence, r.status, r.priority,
              r.assignee_id AS "assigneeId", a.username AS "assigneeName",
              r.resolution_note AS "resolutionNote",
              r.resolved_by AS "resolvedBy", ra.username AS "resolvedByName",
              r.created_at AS "createdAt", r.resolved_at AS "resolvedAt"
       FROM reports r
       LEFT JOIN users u ON u.id = r.reporter_id
       LEFT JOIN admin_users a ON a.id = r.assignee_id
       LEFT JOIN admin_users ra ON ra.id = r.resolved_by
       WHERE r.id = $1`,
      [id],
    )
    const row = rows[0]
    if (!row) throw adminErrors.reportNotFound()
    return {
      ...reportRow(row),
      detail: row.detail,
      evidence: row.evidence,
      resolutionNote: row.resolutionNote,
      resolvedBy: toNumber(row.resolvedBy),
      resolvedByName: row.resolvedByName,
    }
  }

  async takeReport(
    id: number,
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<AdminReportDetail> {
    await this.dataSource.transaction(async (manager) => {
      const row = await this.lockReport(manager, id)
      if (row.status === 'resolved' || row.status === 'rejected') {
        throw adminErrors.reportStateConflict()
      }
      if (row.assigneeId !== null && Number(row.assigneeId) !== principal.id) {
        throw adminErrors.reportAlreadyAssigned()
      }
      if (row.status === 'processing' && Number(row.assigneeId) === principal.id) {
        return
      }
      const before = { status: row.status, assigneeId: toNumber(row.assigneeId) }
      row.status = 'processing'
      row.assigneeId = principal.id
      await manager.getRepository(ReportEntity).save(row)
      await this.auditService.log(manager, {
        adminId: principal.id,
        actorName: principal.username,
        action: 'report.assign',
        targetType: 'report',
        targetId: String(id),
        before,
        after: { status: 'processing', assigneeId: principal.id },
        ip: meta.ip,
        userAgent: meta.userAgent,
      })
    })
    return this.getReport(id)
  }

  async resolveReport(
    id: number,
    dto: ResolveReportDto,
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<AdminReportDetail> {
    await this.dataSource.transaction(async (manager) => {
      const row = await this.lockReport(manager, id)
      if (row.status === 'resolved' || row.status === 'rejected') return
      const before = { status: row.status }
      row.status = dto.status
      row.resolutionNote = dto.note?.trim() || null
      row.resolvedBy = principal.id
      row.resolvedAt = new Date()
      await manager.getRepository(ReportEntity).save(row)
      await this.auditService.log(manager, {
        adminId: principal.id,
        actorName: principal.username,
        action: 'report.resolve',
        targetType: 'report',
        targetId: String(id),
        before,
        after: { status: row.status, resolutionNote: row.resolutionNote },
        note: row.resolutionNote,
        ip: meta.ip,
        userAgent: meta.userAgent,
      })
    })
    return this.getReport(id)
  }

  async listTickets(
    query: AdminTicketQueryDto,
  ): Promise<AdminPageResult<AdminTicketView>> {
    const page = query.page ?? 1
    const pageSize = query.pageSize ?? 20
    const params: unknown[] = []
    const conditions: string[] = []
    if (query.status) {
      params.push(query.status)
      conditions.push(`t.status = $${params.length}`)
    }
    if (query.category) {
      params.push(query.category)
      conditions.push(`t.category = $${params.length}`)
    }
    if (query.priority) {
      params.push(query.priority)
      conditions.push(`t.priority = $${params.length}`)
    }
    const q = normalizeQueryText(query.q)
    if (q) {
      params.push(`%${escapeLike(q)}%`)
      conditions.push(`t.subject ILIKE $${params.length} ESCAPE '!'`)
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''
    const rows = await this.dataSource.query<TicketRow[]>(
      `SELECT t.id, t.user_id AS "userId", u.nickname AS "userName",
              t.subject, t.category, t.status, t.priority,
              t.assignee_id AS "assigneeId", a.username AS "assigneeName",
              (SELECT m.content FROM ticket_messages m
               WHERE m.ticket_id = t.id AND m.internal = false
               ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS "lastMessage",
              (SELECT COUNT(*)::int FROM ticket_messages m WHERE m.ticket_id = t.id) AS "messageCount",
              t.created_at AS "createdAt", t.updated_at AS "updatedAt", t.closed_at AS "closedAt"
       FROM support_tickets t
       LEFT JOIN users u ON u.id = t.user_id
       LEFT JOIN admin_users a ON a.id = t.assignee_id
       ${where}
       ORDER BY CASE WHEN t.status = 'closed' THEN 1 ELSE 0 END, t.updated_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, pageSize, (page - 1) * pageSize],
    )
    const totalRows = await this.dataSource.query<CountRow[]>(
      `SELECT COUNT(*)::int AS total FROM support_tickets t ${where}`,
      params,
    )
    return toPageResult(
      rows.map(ticketRow),
      toNumber(totalRows[0]?.total) ?? 0,
      page,
      pageSize,
    )
  }

  async getTicket(id: number): Promise<AdminTicketDetail> {
    const rows = await this.dataSource.query<TicketRow[]>(
      `SELECT t.id, t.user_id AS "userId", u.nickname AS "userName",
              u.phone AS "userPhone",
              t.subject, t.category, t.status, t.priority,
              t.assignee_id AS "assigneeId", a.username AS "assigneeName",
              (SELECT COUNT(*)::int FROM ticket_messages m WHERE m.ticket_id = t.id) AS "messageCount",
              t.created_at AS "createdAt", t.updated_at AS "updatedAt", t.closed_at AS "closedAt"
       FROM support_tickets t
       LEFT JOIN users u ON u.id = t.user_id
       LEFT JOIN admin_users a ON a.id = t.assignee_id
       WHERE t.id = $1`,
      [id],
    )
    const row = rows[0]
    if (!row) throw adminErrors.ticketNotFound()

    const messages = await this.dataSource.query<TicketMessageRow[]>(
      `SELECT m.id, m.sender_type AS "senderType",
              CASE WHEN m.sender_type = 'user' THEN u.nickname ELSE a.username END AS "senderName",
              m.content, m.internal, m.attachments, m.created_at AS "createdAt"
       FROM ticket_messages m
       LEFT JOIN users u ON m.sender_type = 'user' AND u.id = m.sender_id
       LEFT JOIN admin_users a ON m.sender_type = 'admin' AND a.id = m.sender_id
       WHERE m.ticket_id = $1
       ORDER BY m.created_at ASC, m.id ASC`,
      [id],
    )
    return {
      ...ticketRow({ ...row, lastMessage: null }),
      userPhoneMasked: maskPhone(row.userPhone),
      messages: messages.map((message) => ({
        id: Number(message.id),
        senderType: message.senderType,
        senderName: message.senderName,
        content: message.content,
        internal: message.internal,
        attachments: message.attachments ?? [],
        createdAt: message.createdAt,
      })),
    }
  }

  async takeTicket(
    id: number,
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<AdminTicketDetail> {
    await this.dataSource.transaction(async (manager) => {
      const row = await this.lockTicket(manager, id)
      if (row.status === 'closed') throw adminErrors.ticketClosed()
      if (row.assigneeId !== null && Number(row.assigneeId) !== principal.id) {
        throw adminErrors.ticketAlreadyAssigned()
      }
      if (Number(row.assigneeId) === principal.id && row.status === 'processing') {
        return
      }
      const before = { status: row.status, assigneeId: toNumber(row.assigneeId) }
      row.assigneeId = principal.id
      if (row.status === 'open' || row.status === 'waiting_user') {
        row.status = 'processing'
      }
      await manager.getRepository(SupportTicketEntity).save(row)
      await this.auditService.log(manager, {
        adminId: principal.id,
        actorName: principal.username,
        action: 'ticket.assign',
        targetType: 'ticket',
        targetId: String(id),
        before,
        after: { status: row.status, assigneeId: principal.id },
        ip: meta.ip,
        userAgent: meta.userAgent,
      })
    })
    return this.getTicket(id)
  }

  async replyTicket(
    id: number,
    dto: AdminTicketReplyDto,
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<AdminTicketDetail> {
    await this.dataSource.transaction(async (manager) => {
      const row = await this.lockTicket(manager, id)
      if (row.status === 'closed') throw adminErrors.ticketClosed()
      const internal = dto.internal ?? false
      const messageRepo = manager.getRepository(TicketMessageEntity)
      const message = await messageRepo.save(
        messageRepo.create({
          ticketId: id,
          senderType: 'admin',
          senderId: principal.id,
          content: dto.content.trim(),
          internal,
        }),
      )
      if (!internal) row.status = 'waiting_user'
      await manager.getRepository(SupportTicketEntity).save(row)
      await this.auditService.log(manager, {
        adminId: principal.id,
        actorName: principal.username,
        action: 'ticket.reply',
        targetType: 'ticket',
        targetId: String(id),
        after: { messageId: Number(message.id), internal, status: row.status },
        ip: meta.ip,
        userAgent: meta.userAgent,
      })
    })
    return this.getTicket(id)
  }

  async setTicketStatus(
    id: number,
    status: string,
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<AdminTicketDetail> {
    await this.dataSource.transaction(async (manager) => {
      const row = await this.lockTicket(manager, id)
      if (row.status === status) return
      if (row.status === 'closed' && status !== 'open') {
        throw adminErrors.ticketStateConflict()
      }
      const before = { status: row.status, closedAt: row.closedAt }
      row.status = status
      row.closedAt = status === 'closed' ? new Date() : null
      await manager.getRepository(SupportTicketEntity).save(row)
      await this.auditService.log(manager, {
        adminId: principal.id,
        actorName: principal.username,
        action: 'ticket.status',
        targetType: 'ticket',
        targetId: String(id),
        before,
        after: { status: row.status },
        ip: meta.ip,
        userAgent: meta.userAgent,
      })
    })
    return this.getTicket(id)
  }

  private async lockReport(
    manager: EntityManager,
    id: number,
  ): Promise<ReportEntity> {
    const row = await manager
      .getRepository(ReportEntity)
      .createQueryBuilder('r')
      .setLock('pessimistic_write')
      .where('r.id = :id', { id })
      .getOne()
    if (!row) throw adminErrors.reportNotFound()
    return row
  }

  private async lockTicket(
    manager: EntityManager,
    id: number,
  ): Promise<SupportTicketEntity> {
    const row = await manager
      .getRepository(SupportTicketEntity)
      .createQueryBuilder('t')
      .setLock('pessimistic_write')
      .where('t.id = :id', { id })
      .getOne()
    if (!row) throw adminErrors.ticketNotFound()
    return row
  }
}
