import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common'
import { Interval } from '@nestjs/schedule'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import { DataSource, Repository } from 'typeorm'
import { MailMessageEntity } from './mail-message.entity'
import { MailDeliveryEntity } from './mail-delivery.entity'
import { EconomyLedgerService } from '../economy/economy-ledger.service'
import type { LedgerCurrency } from '../economy/economy-ledger.service'

const MAIL_EXPIRED = () =>
  new BadRequestException({ code: 'MAIL_EXPIRED', message: '邮件已过期' })

export interface PlayerMailItem {
  id: number
  title: string
  reward: Record<string, number> | null
  readAt: Date | null
  claimedAt: Date | null
  expiresAt: Date | null
  createdAt: Date
}

export interface PlayerMailDetail extends PlayerMailItem {
  body: string
}

/** 游戏内邮件：投递、玩家已读/领取、定时发送。奖励统一记入 economy_ledger。 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name)

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectRepository(MailMessageEntity)
    private readonly mailRepo: Repository<MailMessageEntity>,
    @InjectRepository(MailDeliveryEntity)
    private readonly deliveryRepo: Repository<MailDeliveryEntity>,
    private readonly ledgerService: EconomyLedgerService,
  ) {}

  /** 每分钟发送到期的定时邮件 */
  @Interval(60_000)
  async sendDueMails(): Promise<void> {
    try {
      const due = await this.dataSource.query<
        Array<{ id: string }>
      >(
        `SELECT id FROM mail_messages
         WHERE status = 'scheduled' AND scheduled_at IS NOT NULL AND scheduled_at <= now()
         ORDER BY scheduled_at ASC LIMIT 20`,
      )
      for (const row of due) {
        try {
          await this.dispatch(Number(row.id))
        } catch (error) {
          this.logger.error(
            `scheduled mail ${row.id} dispatch failed: ${(error as Error).message}`,
          )
        }
      }
    } catch (error) {
      this.logger.error(`mail scheduler tick failed: ${(error as Error).message}`)
    }
  }

  /** 立即投递：draft/scheduled → sent，并按受众物化投递记录（幂等） */
  async dispatch(mailId: number): Promise<number> {
    return this.dataSource.transaction(async (manager) => {
      const mail = await manager
        .getRepository(MailMessageEntity)
        .createQueryBuilder('m')
        .setLock('pessimistic_write')
        .where('m.id = :id', { id: mailId })
        .getOne()
      if (!mail) throw new NotFoundException('MAIL_NOT_FOUND')
      if (mail.status === 'sent') return 0
      if (mail.status === 'cancelled') {
        throw new BadRequestException({ code: 'MAIL_CANCELLED', message: '邮件已取消' })
      }
      let count = 0
      if (mail.audience.type === 'all') {
        const rows = await manager.query<Array<{ count: string | number }>>(
          `WITH inserted AS (
             INSERT INTO mail_deliveries (mail_id, user_id)
             SELECT $1, id FROM users
             ON CONFLICT ("mail_id", "user_id") DO NOTHING
             RETURNING 1
           )
           SELECT COUNT(*)::int AS count FROM inserted`,
          [mailId],
        )
        count = Number(rows[0]?.count ?? 0)
      } else {
        const userId = mail.audience.userId
        const users = await manager.query<Array<{ id: string }>>(
          `SELECT id FROM users WHERE id = $1`,
          [userId],
        )
        if (users.length === 0) {
          throw new BadRequestException({ code: 'USER_NOT_FOUND', message: '收件玩家不存在' })
        }
        const rows = await manager.query<Array<{ count: string | number }>>(
          `WITH inserted AS (
             INSERT INTO mail_deliveries (mail_id, user_id)
             VALUES ($1, $2)
             ON CONFLICT ("mail_id", "user_id") DO NOTHING
             RETURNING 1
           )
           SELECT COUNT(*)::int AS count FROM inserted`,
          [mailId, userId],
        )
        count = Number(rows[0]?.count ?? 0)
      }
      mail.status = 'sent'
      await manager.getRepository(MailMessageEntity).save(mail)
      return count
    })
  }

  async listMine(userId: number): Promise<{
    unread: number
    list: PlayerMailItem[]
  }> {
    const rows = await this.dataSource.query<
      Array<{
        id: string
        title: string
        reward: Record<string, number> | null
        readAt: Date | null
        claimedAt: Date | null
        expiresAt: Date | null
        createdAt: Date
      }>
    >(
      `SELECT m.id, m.title, m.reward,
              d.read_at AS "readAt", d.claimed_at AS "claimedAt",
              m.expires_at AS "expiresAt", m.created_at AS "createdAt"
       FROM mail_deliveries d
       JOIN mail_messages m ON m.id = d.mail_id
       WHERE d.user_id = $1 AND m.status = 'sent'
       ORDER BY m.created_at DESC
       LIMIT 50`,
      [userId],
    )
    const list = rows.map((row) => ({
      id: Number(row.id),
      title: row.title,
      reward: row.reward,
      readAt: row.readAt,
      claimedAt: row.claimedAt,
      expiresAt: row.expiresAt,
      createdAt: row.createdAt,
    }))
    return { unread: list.filter((item) => item.readAt === null).length, list }
  }

  async getDetail(userId: number, mailId: number): Promise<PlayerMailDetail> {
    const delivery = await this.deliveryRepo.findOne({
      where: { mailId, userId },
    })
    if (!delivery) throw new NotFoundException('MAIL_NOT_FOUND')
    const mail = await this.mailRepo.findOne({ where: { id: mailId } })
    if (!mail || mail.status !== 'sent') {
      throw new NotFoundException('MAIL_NOT_FOUND')
    }
    if (!delivery.readAt) {
      delivery.readAt = new Date()
      await this.deliveryRepo.save(delivery)
    }
    return {
      id: Number(mail.id),
      title: mail.title,
      body: mail.body,
      reward: (mail.reward as Record<string, number> | null) ?? null,
      readAt: delivery.readAt,
      claimedAt: delivery.claimedAt,
      expiresAt: mail.expiresAt,
      createdAt: mail.createdAt,
    }
  }

  async claim(userId: number, mailId: number): Promise<{
    ok: true
    claimed: boolean
    reward: Record<string, number> | null
  }> {
    return this.dataSource.transaction(async (manager) => {
      const delivery = await manager
        .getRepository(MailDeliveryEntity)
        .createQueryBuilder('d')
        .setLock('pessimistic_write')
        .where('d.mailId = :mailId AND d.userId = :userId', { mailId, userId })
        .getOne()
      if (!delivery) throw new NotFoundException('MAIL_NOT_FOUND')
      const mail = await manager.getRepository(MailMessageEntity).findOne({
        where: { id: mailId },
      })
      if (!mail || mail.status !== 'sent') {
        throw new NotFoundException('MAIL_NOT_FOUND')
      }
      if (mail.expiresAt && mail.expiresAt.getTime() <= Date.now()) {
        throw MAIL_EXPIRED()
      }
      const reward = mail.reward as Record<string, number> | null
      if (!reward || Object.keys(reward).length === 0) {
        throw new BadRequestException({
          code: 'MAIL_NO_REWARD',
          message: '该邮件没有可领取的奖励',
        })
      }
      if (delivery.claimedAt) {
        return { ok: true, claimed: false, reward }
      }

      for (const [currency, amount] of Object.entries(reward)) {
        if (typeof amount !== 'number' || !Number.isInteger(amount) || amount <= 0) {
          continue
        }
        await this.ledgerService.apply(manager, {
          userId,
          currency: currency as LedgerCurrency,
          delta: amount,
          source: 'mail',
          reason: `邮件奖励：${mail.title}`,
          referenceType: 'mail',
          referenceId: String(mailId),
          idempotencyKey: `mail:${mailId}:${userId}:${currency}`,
        })
      }
      delivery.claimedAt = new Date()
      await manager.getRepository(MailDeliveryEntity).save(delivery)
      return { ok: true, claimed: true, reward }
    })
  }
}
