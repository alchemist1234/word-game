import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import { DataSource, EntityManager, Repository } from 'typeorm'
import { ReportEntity } from './report.entity'
import { SupportTicketEntity } from './support-ticket.entity'
import { TicketMessageEntity } from './ticket-message.entity'
import type { CreateReportDto, CreateTicketDto, TicketMessageDto } from './dto/support.dto'

export interface MyReportView {
  id: number
  targetType: string
  targetId: string
  reason: string
  status: string
  createdAt: Date
  resolvedAt: Date | null
}

export interface MyTicketView {
  id: number
  subject: string
  category: string
  status: string
  priority: string
  lastMessage: string | null
  createdAt: Date
  updatedAt: Date
}

export interface TicketMessageView {
  id: number
  senderType: string
  content: string
  internal: boolean
  createdAt: Date
}

export interface MyTicketDetail extends MyTicketView {
  messages: TicketMessageView[]
}

/** 玩家侧举报 / 工单（技术设计 §16.2） */
@Injectable()
export class SupportService {
  constructor(
    @InjectRepository(ReportEntity)
    private readonly reportRepo: Repository<ReportEntity>,
    @InjectRepository(SupportTicketEntity)
    private readonly ticketRepo: Repository<SupportTicketEntity>,
    @InjectRepository(TicketMessageEntity)
    private readonly messageRepo: Repository<TicketMessageEntity>,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  async createReport(userId: number, dto: CreateReportDto): Promise<{ id: number; status: string }> {
    // 辱骂/作弊默认高优先级，便于客服排队
    const priority =
      dto.reason === 'abuse' || dto.reason === 'cheat' ? 'high' : 'normal'
    const entity = this.reportRepo.create({
      reporterId: userId,
      targetType: dto.targetType,
      targetId: dto.targetId.trim(),
      reason: dto.reason,
      detail: dto.detail?.trim() || null,
      evidence: dto.evidence ?? null,
      priority,
      status: 'pending',
    })
    const saved = await this.reportRepo.save(entity)
    return { id: Number(saved.id), status: saved.status }
  }

  async mineReports(userId: number): Promise<MyReportView[]> {
    const rows = await this.reportRepo.find({
      where: { reporterId: userId },
      order: { createdAt: 'DESC' },
      take: 50,
    })
    return rows.map((row) => ({
      id: Number(row.id),
      targetType: row.targetType,
      targetId: row.targetId,
      reason: row.reason,
      status: row.status,
      createdAt: row.createdAt,
      resolvedAt: row.resolvedAt,
    }))
  }

  async createTicket(userId: number, dto: CreateTicketDto): Promise<MyTicketDetail> {
    const priority = dto.category === 'ban_appeal' || dto.category === 'recharge' ? 'high' : 'normal'
    const ticket = await this.dataSource.transaction(async (manager) => {
      const ticketRepo = manager.getRepository(SupportTicketEntity)
      const messageRepo = manager.getRepository(TicketMessageEntity)
      const created = await ticketRepo.save(
        ticketRepo.create({
          userId,
          subject: dto.subject.trim(),
          category: dto.category,
          priority,
          status: 'open',
        }),
      )
      await messageRepo.save(
        messageRepo.create({
          ticketId: Number(created.id),
          senderType: 'user',
          senderId: userId,
          content: dto.content.trim(),
          internal: false,
        }),
      )
      return created
    })
    return this.getTicket(userId, Number(ticket.id))
  }

  async mineTickets(userId: number): Promise<MyTicketView[]> {
    const rows = await this.dataSource.query<
      Array<{
        id: string
        subject: string
        category: string
        status: string
        priority: string
        lastMessage: string | null
        createdAt: Date
        updatedAt: Date
      }>
    >(
      `SELECT t.id, t.subject, t.category, t.status, t.priority,
              (SELECT m.content FROM ticket_messages m
               WHERE m.ticket_id = t.id AND m.internal = false
               ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS "lastMessage",
              t.created_at AS "createdAt", t.updated_at AS "updatedAt"
       FROM support_tickets t
       WHERE t.user_id = $1
       ORDER BY t.updated_at DESC
       LIMIT 50`,
      [userId],
    )
    return rows.map((row) => ({
      id: Number(row.id),
      subject: row.subject,
      category: row.category,
      status: row.status,
      priority: row.priority,
      lastMessage: row.lastMessage,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }))
  }

  async getTicket(userId: number, id: number): Promise<MyTicketDetail> {
    const ticket = await this.ticketRepo.findOne({ where: { id } })
    if (!ticket || Number(ticket.userId) !== userId) {
      throw new NotFoundException('TICKET_NOT_FOUND')
    }
    // 玩家视角不返回管理员内部备注
    const messages = await this.messageRepo.find({
      where: { ticketId: id, internal: false },
      order: { createdAt: 'ASC' },
    })
    return {
      id: Number(ticket.id),
      subject: ticket.subject,
      category: ticket.category,
      status: ticket.status,
      priority: ticket.priority,
      lastMessage: messages.length > 0 ? messages[messages.length - 1].content : null,
      createdAt: ticket.createdAt,
      updatedAt: ticket.updatedAt,
      messages: messages.map((message) => ({
        id: Number(message.id),
        senderType: message.senderType,
        content: message.content,
        internal: message.internal,
        createdAt: message.createdAt,
      })),
    }
  }

  async addUserMessage(
    userId: number,
    id: number,
    dto: TicketMessageDto,
  ): Promise<{ ok: true }> {
    await this.dataSource.transaction(async (manager) => {
      const ticket = await this.lockTicket(manager, id)
      if (!ticket || Number(ticket.userId) !== userId) {
        throw new NotFoundException('TICKET_NOT_FOUND')
      }
      if (ticket.status === 'closed') {
        throw new BadRequestException('TICKET_CLOSED')
      }
      await manager.getRepository(TicketMessageEntity).save(
        manager.getRepository(TicketMessageEntity).create({
          ticketId: id,
          senderType: 'user',
          senderId: userId,
          content: dto.content.trim(),
          internal: false,
        }),
      )
      // 用户回复后回到处理中，提醒客服继续跟进
      if (ticket.status === 'waiting_user') {
        ticket.status = 'processing'
      }
      await manager.getRepository(SupportTicketEntity).save(ticket)
    })
    return { ok: true }
  }

  private async lockTicket(
    manager: EntityManager,
    id: number,
  ): Promise<SupportTicketEntity | null> {
    return manager
      .getRepository(SupportTicketEntity)
      .createQueryBuilder('t')
      .setLock('pessimistic_write')
      .where('t.id = :id', { id })
      .getOne()
  }
}
