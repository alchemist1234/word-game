import type { DataSource, EntityManager } from 'typeorm'
import { MailService } from './mail.service'
import { MailMessageEntity } from './mail-message.entity'
import { MailDeliveryEntity } from './mail-delivery.entity'
import type { EconomyLedgerService } from '../economy/economy-ledger.service'

function makeService(options: {
  mail?: Partial<MailMessageEntity> | null
  delivery?: Partial<MailDeliveryEntity> | null
}): {
  service: MailService
  ledger: { apply: jest.Mock }
  deliveryRepo: { save: jest.Mock }
  manager: { query: jest.Mock; getRepository: jest.Mock }
} {
  const mail = options.mail === undefined
    ? ({
        id: 3,
        title: '补偿邮件',
        body: '内容',
        status: 'sent',
        reward: { coins: 100 },
        expiresAt: null,
      } as MailMessageEntity)
    : options.mail
  const delivery = options.delivery === undefined
    ? ({
        id: 1,
        mailId: 3,
        userId: 7,
        readAt: null,
        claimedAt: null,
      } as MailDeliveryEntity)
    : options.delivery

  const mailRepo = {
    findOne: jest.fn(async () => mail),
    save: jest.fn(async (value: MailMessageEntity) => value),
    createQueryBuilder: jest.fn(() => {
      const builder: { setLock: jest.Mock; where: jest.Mock; getOne: jest.Mock } = {
        setLock: jest.fn(),
        where: jest.fn(),
        getOne: jest.fn(async () => mail),
      }
      builder.setLock.mockReturnValue(builder)
      builder.where.mockReturnValue(builder)
      return builder
    }),
  }
  const deliveryRepo = {
    findOne: jest.fn(async () => delivery),
    save: jest.fn(async (value: MailDeliveryEntity) => value),
    createQueryBuilder: jest.fn(() => {
      const builder: { setLock: jest.Mock; where: jest.Mock; getOne: jest.Mock } = {
        setLock: jest.fn(),
        where: jest.fn(),
        getOne: jest.fn(async () => delivery),
      }
      builder.setLock.mockReturnValue(builder)
      builder.where.mockReturnValue(builder)
      return builder
    }),
  }
  const manager = {
    query: jest.fn(async (sql: string) => {
      if (sql.includes('COUNT(*)::int AS count')) return [{ count: 3 }]
      return undefined
    }),
    getRepository: jest.fn((entity: unknown) =>
      entity === (MailDeliveryEntity as unknown) ? deliveryRepo : mailRepo,
    ),
  }
  const dataSource = {
    transaction: jest.fn(
      async (callback: (value: EntityManager) => Promise<unknown>) =>
        callback(manager as unknown as EntityManager),
    ),
    query: jest.fn(async () => []),
  }
  const ledger = { apply: jest.fn(async () => ({ id: 1 })) }
  const service = new MailService(
    dataSource as unknown as DataSource,
    mailRepo as never,
    deliveryRepo as never,
    ledger as unknown as EconomyLedgerService,
  )
  return { service, ledger, deliveryRepo, manager }
}

describe('MailService', () => {
  it('claims a reward once and writes a ledger entry per currency', async () => {
    const ctx = makeService({})
    const result = await ctx.service.claim(7, 3)
    expect(result).toMatchObject({ claimed: true, reward: { coins: 100 } })
    expect(ctx.ledger.apply).toHaveBeenCalledWith(
      ctx.manager,
      expect.objectContaining({
        userId: 7,
        currency: 'coins',
        delta: 100,
        source: 'mail',
        idempotencyKey: 'mail:3:7:coins',
      }),
    )
    expect(ctx.deliveryRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ claimedAt: expect.any(Date) }),
    )
  })

  it('returns claimed=false when already claimed', async () => {
    const ctx = makeService({
      delivery: { id: 1, mailId: 3, userId: 7, claimedAt: new Date() },
    })
    const result = await ctx.service.claim(7, 3)
    expect(result.claimed).toBe(false)
    expect(ctx.ledger.apply).not.toHaveBeenCalled()
  })

  it('rejects expired mail and mail without rewards', async () => {
    const expired = makeService({
      mail: {
        id: 3,
        title: '过期',
        body: '',
        status: 'sent',
        reward: { coins: 1 },
        expiresAt: new Date('2020-01-01T00:00:00Z'),
      } as MailMessageEntity,
    })
    await expect(expired.service.claim(7, 3)).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'MAIL_EXPIRED' }),
    })

    const empty = makeService({
      mail: {
        id: 3,
        title: '无奖励',
        body: '',
        status: 'sent',
        reward: null,
      } as MailMessageEntity,
    })
    await expect(empty.service.claim(7, 3)).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'MAIL_NO_REWARD' }),
    })
  })

  it('dispatches an all-users mail and marks it sent', async () => {
    const mail = {
      id: 3,
      title: '公告',
      body: '',
      status: 'draft',
      audience: { type: 'all' },
      reward: null,
    } as MailMessageEntity
    const ctx = makeService({ mail })
    const count = await ctx.service.dispatch(3)
    expect(count).toBe(3)
    expect(mail.status).toBe('sent')
    expect(ctx.manager.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO mail_deliveries'),
      [3],
    )
  })
})
