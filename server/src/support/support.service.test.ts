import type { DataSource, EntityManager, Repository } from 'typeorm'
import { SupportService } from './support.service'
import { ReportEntity } from './report.entity'
import { SupportTicketEntity } from './support-ticket.entity'
import { TicketMessageEntity } from './ticket-message.entity'

function makeService(): {
  service: SupportService
  reports: ReportEntity[]
  tickets: SupportTicketEntity[]
  messages: TicketMessageEntity[]
  repo: { report: Record<string, jest.Mock>; ticket: Record<string, jest.Mock>; message: Record<string, jest.Mock> }
} {
  const reports: ReportEntity[] = []
  const tickets: SupportTicketEntity[] = []
  const messages: TicketMessageEntity[] = []
  let nextId = 1

  const reportRepo = {
    create: jest.fn((value: Partial<ReportEntity>) => value as ReportEntity),
    save: jest.fn(async (value: ReportEntity) => {
      value.id = nextId++
      reports.push(value)
      return value
    }),
    find: jest.fn(async ({ where }: { where: { reporterId: number } }) =>
      reports.filter((row) => Number(row.reporterId) === where.reporterId),
    ),
  }
  const ticketRepo = {
    create: jest.fn((value: Partial<SupportTicketEntity>) => value as SupportTicketEntity),
    save: jest.fn(async (value: SupportTicketEntity) => {
      if (!value.id) {
        value.id = nextId++
        tickets.push(value)
      }
      return value
    }),
    findOne: jest.fn(async ({ where }: { where: { id: number } }) =>
      tickets.find((row) => Number(row.id) === where.id) ?? null,
    ),
    createQueryBuilder: jest.fn(() => {
      const builder: {
        setLock: jest.Mock
        where: jest.Mock
        getOne: jest.Mock
      } = {
        setLock: jest.fn(),
        where: jest.fn(),
        getOne: jest.fn(async () => tickets[0] ?? null),
      }
      builder.setLock.mockReturnValue(builder)
      builder.where.mockReturnValue(builder)
      return builder
    }),
  }
  const messageRepo = {
    create: jest.fn((value: Partial<TicketMessageEntity>) => value as TicketMessageEntity),
    save: jest.fn(async (value: TicketMessageEntity) => {
      value.id = nextId++
      messages.push(value)
      return value
    }),
    find: jest.fn(async ({ where }: { where: { ticketId: number; internal: boolean } }) =>
      messages.filter(
        (row) =>
          Number(row.ticketId) === where.ticketId &&
          row.internal === where.internal,
      ),
    ),
  }
  const manager = {
    getRepository: jest.fn((entity: unknown) => {
      if (entity === (ReportEntity as unknown)) return reportRepo
      if (entity === (SupportTicketEntity as unknown)) return ticketRepo
      return messageRepo
    }),
  }
  const dataSource = {
    transaction: jest.fn(
      async (callback: (value: EntityManager) => Promise<unknown>) =>
        callback(manager as unknown as EntityManager),
    ),
    query: jest.fn(async () => [
      {
        id: '1',
        subject: '充值未到账',
        category: 'recharge',
        status: 'open',
        priority: 'high',
        lastMessage: '你好',
        createdAt: new Date('2026-11-01T00:00:00Z'),
        updatedAt: new Date('2026-11-01T00:00:00Z'),
      },
    ]),
  }
  const service = new SupportService(
    reportRepo as unknown as Repository<ReportEntity>,
    ticketRepo as unknown as Repository<SupportTicketEntity>,
    messageRepo as unknown as Repository<TicketMessageEntity>,
    dataSource as unknown as DataSource,
  )
  return {
    service,
    reports,
    tickets,
    messages,
    repo: { report: reportRepo, ticket: ticketRepo, message: messageRepo },
  }
}

describe('SupportService (player)', () => {
  it('creates a report with high priority for abuse and keeps detail trimmed', async () => {
    const ctx = makeService()
    const result = await ctx.service.createReport(7, {
      targetType: 'user',
      targetId: ' 42 ',
      reason: 'abuse',
      detail: '  辱骂  ',
    })
    expect(result).toMatchObject({ status: 'pending' })
    expect(ctx.reports[0]).toMatchObject({
      reporterId: 7,
      targetId: '42',
      priority: 'high',
      detail: '辱骂',
    })
  })

  it('creates a ticket with its first user message', async () => {
    const ctx = makeService()
    const ticket = await ctx.service.createTicket(7, {
      subject: '  充值未到账 ',
      category: 'recharge',
      content: '  支付成功但没有到账 ',
    })
    expect(ticket).toMatchObject({ subject: '充值未到账', status: 'open', priority: 'high' })
    expect(ctx.messages[0]).toMatchObject({
      senderType: 'user',
      content: '支付成功但没有到账',
      internal: false,
    })
  })

  it('hides internal admin notes from the player view', async () => {
    const ctx = makeService()
    const ticket = await ctx.service.createTicket(7, {
      subject: '问题',
      category: 'bug',
      content: '描述',
    })
    ctx.messages.push({
      id: 99,
      ticketId: ticket.id,
      senderType: 'admin',
      senderId: 1,
      content: '内部备注',
      attachments: [],
      internal: true,
      createdAt: new Date(),
    } as TicketMessageEntity)
    const detail = await ctx.service.getTicket(7, ticket.id)
    expect(detail.messages.every((message) => !message.internal)).toBe(true)
    expect(detail.messages.map((message) => message.content)).not.toContain('内部备注')
  })

  it('blocks messages on closed tickets and moves waiting_user back to processing', async () => {
    const closed = makeService()
    const closedTicket = await closed.service.createTicket(7, {
      subject: '问题',
      category: 'bug',
      content: '描述',
    })
    closed.tickets[0].status = 'closed'
    await expect(
      closed.service.addUserMessage(7, closedTicket.id, { content: '补充' }),
    ).rejects.toMatchObject({ message: 'TICKET_CLOSED' })

    const waiting = makeService()
    const waitingTicket = await waiting.service.createTicket(7, {
      subject: '问题',
      category: 'bug',
      content: '描述',
    })
    waiting.tickets[0].status = 'waiting_user'
    await waiting.service.addUserMessage(7, waitingTicket.id, { content: '补充' })
    expect(waiting.tickets[0].status).toBe('processing')
    expect(waiting.messages).toHaveLength(2)
  })

  it('rejects access to another user’s ticket', async () => {
    const ctx = makeService()
    const ticket = await ctx.service.createTicket(7, {
      subject: '问题',
      category: 'bug',
      content: '描述',
    })
    await expect(ctx.service.getTicket(8, ticket.id)).rejects.toMatchObject({
      message: 'TICKET_NOT_FOUND',
    })
  })

  it('lists tickets with the last visible message', async () => {
    const ctx = makeService()
    const list = await ctx.service.mineTickets(7)
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ subject: '充值未到账', lastMessage: '你好' })
  })
})
