import type { DataSource, EntityManager } from 'typeorm'
import { AdminSupportService } from './admin-support.service'
import { ReportEntity } from '../../support/report.entity'
import { SupportTicketEntity } from '../../support/support-ticket.entity'
import { TicketMessageEntity } from '../../support/ticket-message.entity'
import type { AdminAuditService } from '../audit/admin-audit.service'
import type { AdminPrincipal } from '../common/admin-principal'

const PRINCIPAL: AdminPrincipal = {
  id: 9,
  username: 'support1',
  displayName: '客服一号',
  role: 'support',
  roleCodes: ['support'],
  permissions: ['report.read', 'report.handle', 'ticket.read', 'ticket.handle'],
  mfaEnabled: true,
}
const META = { ip: '10.0.0.1', userAgent: 'jest' }
const NOW = new Date('2026-11-01T00:00:00Z')

function makeReport(overrides: Partial<ReportEntity> = {}): ReportEntity {
  return {
    id: 1,
    reporterId: 7,
    targetType: 'user',
    targetId: '42',
    reason: 'abuse',
    detail: '辱骂',
    evidence: null,
    status: 'pending',
    priority: 'high',
    assigneeId: null,
    resolutionNote: null,
    resolvedBy: null,
    resolvedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  } as ReportEntity
}

function makeTicket(overrides: Partial<SupportTicketEntity> = {}): SupportTicketEntity {
  return {
    id: 1,
    userId: 7,
    subject: '充值未到账',
    category: 'recharge',
    status: 'open',
    priority: 'high',
    assigneeId: null,
    closedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  } as SupportTicketEntity
}

const REPORT_ROW = {
  id: '1',
  reporterId: '7',
  reporterName: '玩家7',
  targetType: 'user',
  targetId: '42',
  reason: 'abuse',
  status: 'pending',
  priority: 'high',
  assigneeId: null,
  assigneeName: null,
  createdAt: NOW,
  resolvedAt: null,
}

const REPORT_DETAIL_ROW = {
  ...REPORT_ROW,
  detail: '辱骂',
  evidence: { matchId: 'm1' },
  resolutionNote: null,
  resolvedBy: null,
  resolvedByName: null,
}

const TICKET_ROW = {
  id: '1',
  userId: '7',
  userName: '玩家7',
  subject: '充值未到账',
  category: 'recharge',
  status: 'open',
  priority: 'high',
  assigneeId: null,
  assigneeName: null,
  lastMessage: '你好',
  messageCount: '2',
  createdAt: NOW,
  updatedAt: NOW,
  closedAt: null,
}

function makeService(options: {
  report?: ReportEntity | null
  ticket?: SupportTicketEntity | null
}): {
  service: AdminSupportService
  manager: { getRepository: jest.Mock; query: jest.Mock }
  audit: { log: jest.Mock }
  messageRepo: { create: jest.Mock; save: jest.Mock }
} {
  const messageRepo = {
    create: jest.fn((value: Partial<TicketMessageEntity>) => value as TicketMessageEntity),
    save: jest.fn(async (value: TicketMessageEntity) => ({ ...value, id: 5 })),
  }
  const reportRepo = {
    createQueryBuilder: jest.fn(() => {
      const builder: { setLock: jest.Mock; where: jest.Mock; getOne: jest.Mock } = {
        setLock: jest.fn(),
        where: jest.fn(),
        getOne: jest.fn(async () => options.report ?? null),
      }
      builder.setLock.mockReturnValue(builder)
      builder.where.mockReturnValue(builder)
      return builder
    }),
    save: jest.fn(async (value: ReportEntity) => value),
  }
  const ticketRepo = {
    createQueryBuilder: jest.fn(() => {
      const builder: { setLock: jest.Mock; where: jest.Mock; getOne: jest.Mock } = {
        setLock: jest.fn(),
        where: jest.fn(),
        getOne: jest.fn(async () => options.ticket ?? null),
      }
      builder.setLock.mockReturnValue(builder)
      builder.where.mockReturnValue(builder)
      return builder
    }),
    save: jest.fn(async (value: SupportTicketEntity) => value),
  }
  const manager = {
    getRepository: jest.fn((entity: unknown) => {
      if (entity === (ReportEntity as unknown)) return reportRepo
      if (entity === (SupportTicketEntity as unknown)) return ticketRepo
      return messageRepo
    }),
    query: jest.fn(async () => undefined),
  }
  const dataSource = {
    transaction: jest.fn(
      async (callback: (value: EntityManager) => Promise<unknown>) =>
        callback(manager as unknown as EntityManager),
    ),
    query: jest.fn(async (sql: string) => {
      if (sql.includes('COUNT(*)::int AS total FROM reports')) return [{ total: '1' }]
      if (sql.includes('COUNT(*)::int AS total FROM support_tickets')) return [{ total: '1' }]
      if (sql.includes('FROM reports r') && sql.includes('WHERE r.id = $1')) {
        return [REPORT_DETAIL_ROW]
      }
      if (sql.includes('FROM reports r')) return [REPORT_ROW]
      if (sql.includes('WHERE t.id = $1')) {
        return [
          {
            ...TICKET_ROW,
            status: options.ticket?.status ?? 'open',
            closedAt: options.ticket?.closedAt ?? null,
            userPhone: '13812345678',
            lastMessage: null,
          },
        ]
      }
      if (sql.includes('FROM support_tickets t')) return [TICKET_ROW]
      if (sql.includes('FROM ticket_messages m')) {
        return [
          {
            id: '1',
            senderType: 'user',
            senderName: '玩家7',
            content: '你好',
            internal: false,
            attachments: [],
            createdAt: NOW,
          },
        ]
      }
      return []
    }),
  }
  const audit = { log: jest.fn(async () => undefined) }
  const service = new AdminSupportService(
    dataSource as unknown as DataSource,
    audit as unknown as AdminAuditService,
  )
  return { service, manager, audit, messageRepo }
}

describe('AdminSupportService reports', () => {
  it('lists reports with pagination', async () => {
    const { service } = makeService({})
    const result = await service.listReports({ page: 1, pageSize: 20 })
    expect(result).toMatchObject({ total: 1, page: 1, pageSize: 20 })
    expect(result.list[0]).toMatchObject({
      id: 1,
      reporterId: 7,
      targetId: '42',
      status: 'pending',
    })
  })

  it('takes a pending report and audits the assignment', async () => {
    const { service, audit } = makeService({ report: makeReport() })
    const detail = await service.takeReport(1, PRINCIPAL, META)
    expect(detail).toMatchObject({ evidence: { matchId: 'm1' } })
    expect(audit.log).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        action: 'report.assign',
        after: expect.objectContaining({ assigneeId: 9 }),
      }),
    )
  })

  it('refuses a report already taken by another admin', async () => {
    const { service } = makeService({
      report: makeReport({ status: 'processing', assigneeId: 3 }),
    })
    await expect(service.takeReport(1, PRINCIPAL, META)).rejects.toMatchObject({
      code: 'REPORT_ALREADY_ASSIGNED',
    })
  })

  it('resolves a report and is idempotent afterwards', async () => {
    const ctx = makeService({ report: makeReport({ status: 'processing', assigneeId: 9 }) })
    await ctx.service.resolveReport(1, { status: 'resolved', note: '已警告' }, PRINCIPAL, META)
    expect(ctx.audit.log).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        action: 'report.resolve',
        after: expect.objectContaining({ status: 'resolved' }),
      }),
    )
    ctx.audit.log.mockClear()
    await ctx.service.resolveReport(1, { status: 'rejected' }, PRINCIPAL, META)
    expect(ctx.audit.log).not.toHaveBeenCalled()
  })
})

describe('AdminSupportService tickets', () => {
  it('loads a ticket detail with masked phone and messages', async () => {
    const { service } = makeService({ ticket: makeTicket() })
    const detail = await service.getTicket(1)
    expect(detail.userPhoneMasked).toBe('138****5678')
    expect(detail.messages[0]).toMatchObject({ content: '你好', senderType: 'user' })
  })

  it('replies publicly and moves the ticket to waiting_user', async () => {
    const ctx = makeService({ ticket: makeTicket({ status: 'processing', assigneeId: 9 }) })
    const ticket = await ctx.service.replyTicket(
      1,
      { content: '已为您补发', internal: false },
      PRINCIPAL,
      META,
    )
    expect(ticket.status).toBe('waiting_user')
    expect(ctx.messageRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ senderType: 'admin', internal: false, content: '已为您补发' }),
    )
    expect(ctx.audit.log).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'ticket.reply' }),
    )
  })

  it('keeps the status for an internal note', async () => {
    const ctx = makeService({ ticket: makeTicket({ status: 'processing', assigneeId: 9 }) })
    await ctx.service.replyTicket(
      1,
      { content: '内部备注', internal: true },
      PRINCIPAL,
      META,
    )
    expect(ctx.messageRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ internal: true }),
    )
  })

  it('rejects replies to a closed ticket', async () => {
    const ctx = makeService({ ticket: makeTicket({ status: 'closed' }) })
    await expect(
      ctx.service.replyTicket(1, { content: '补充' }, PRINCIPAL, META),
    ).rejects.toMatchObject({ code: 'TICKET_CLOSED' })
  })

  it('only allows reopening a closed ticket', async () => {
    const ctx = makeService({ ticket: makeTicket({ status: 'closed' }) })
    await expect(
      ctx.service.setTicketStatus(1, 'processing', PRINCIPAL, META),
    ).rejects.toMatchObject({ code: 'TICKET_STATE_CONFLICT' })
    const reopened = await ctx.service.setTicketStatus(1, 'open', PRINCIPAL, META)
    expect(reopened.status).toBe('open')
  })

  it('closes a ticket and records closedAt', async () => {
    const ctx = makeService({ ticket: makeTicket({ status: 'processing', assigneeId: 9 }) })
    const detail = await ctx.service.setTicketStatus(1, 'closed', PRINCIPAL, META)
    expect(detail.status).toBe('closed')
    expect(ctx.audit.log).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'ticket.status', after: { status: 'closed' } }),
    )
  })
})
