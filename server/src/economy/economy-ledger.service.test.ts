import type { EntityManager } from 'typeorm'
import { EconomyLedgerService } from './economy-ledger.service'
import { EconomyLedgerEntity } from './economy-ledger.entity'

function makeService(): {
  service: EconomyLedgerService
  repo: { create: jest.Mock; save: jest.Mock; findOne: jest.Mock }
  manager: { getRepository: jest.Mock; query: jest.Mock }
} {
  const repo = {
    create: jest.fn((value: Partial<EconomyLedgerEntity>) => value as EconomyLedgerEntity),
    save: jest.fn(async (value: EconomyLedgerEntity) => ({ ...value, id: 5 })),
    findOne: jest.fn(async () => null),
  }
  const manager = {
    getRepository: jest.fn(() => repo),
    query: jest.fn(async (sql: string) => {
      if (sql.includes('SELECT coins')) {
        return [{ coins: 100, diamonds: 5, stamina: 2 }]
      }
      return undefined
    }),
  }
  return {
    service: new EconomyLedgerService(),
    repo,
    manager,
  }
}

describe('EconomyLedgerService', () => {
  it('applies a delta and records before/after balances', async () => {
    const { service, manager, repo } = makeService()
    const result = await service.apply(manager as unknown as EntityManager, {
      userId: 7,
      currency: 'coins',
      delta: 50,
      source: 'admin_adjust',
      reason: '补偿',
      operatorId: 1,
    })
    expect(result).toMatchObject({
      balanceBefore: 100,
      balanceAfter: 150,
      status: 'applied',
      idempotent: false,
    })
    expect(manager.query).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE users SET "coins"'),
      [7, 150],
    )
    expect(repo.save).toHaveBeenCalledWith(
      expect.objectContaining({ delta: 50, balanceBefore: 100, balanceAfter: 150 }),
    )
  })

  it('rejects negative balances and over-cap stamina', async () => {
    const { service, manager } = makeService()
    await expect(
      service.apply(manager as unknown as EntityManager, {
        userId: 7,
        currency: 'coins',
        delta: -200,
        source: 'admin_adjust',
        reason: '扣减',
      }),
    ).rejects.toMatchObject({ response: expect.objectContaining({ code: 'INSUFFICIENT_BALANCE' }) })

    await expect(
      service.apply(manager as unknown as EntityManager, {
        userId: 7,
        currency: 'stamina',
        delta: 4,
        source: 'admin_adjust',
        reason: '补体力',
      }),
    ).rejects.toMatchObject({ response: expect.objectContaining({ code: 'STAMINA_LIMIT' }) })
  })

  it('returns the existing entry for a repeated idempotency key', async () => {
    const { service, manager, repo } = makeService()
    repo.findOne.mockResolvedValueOnce({
      id: 9,
      status: 'applied',
      balanceBefore: 10,
      balanceAfter: 60,
    })
    const result = await service.apply(manager as unknown as EntityManager, {
      userId: 7,
      currency: 'coins',
      delta: 50,
      source: 'admin_adjust',
      reason: '补偿',
      idempotencyKey: 'key-1',
    })
    expect(result).toMatchObject({ id: 9, idempotent: true, balanceAfter: 60 })
    expect(manager.query).not.toHaveBeenCalledWith(
      expect.stringContaining('UPDATE users'),
      expect.anything(),
    )
    expect(repo.save).not.toHaveBeenCalled()
  })
})
