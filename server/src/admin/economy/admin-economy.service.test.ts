import type { DataSource, EntityManager } from 'typeorm'
import { AdminEconomyService } from './admin-economy.service'
import { EconomyLedgerEntity } from '../../economy/economy-ledger.entity'
import type { EconomyLedgerService } from '../../economy/economy-ledger.service'
import type { AdminAuditService } from '../audit/admin-audit.service'
import type { AdminPrincipal } from '../common/admin-principal'

const OPERATOR: AdminPrincipal = {
  id: 1,
  username: 'admin',
  displayName: '管理员',
  role: 'super_admin',
  roleCodes: ['super_admin'],
  permissions: ['economy.read', 'economy.adjust', 'economy.approve_large'],
  mfaEnabled: true,
}
const APPROVER: AdminPrincipal = { ...OPERATOR, id: 2, username: 'admin2' }
const META = { ip: '10.0.0.1', userAgent: 'jest' }
const NOW = new Date('2026-11-01T00:00:00Z')

const LEDGER_ROW = {
  id: '5',
  userId: '7',
  nickname: '玩家7',
  currency: 'coins',
  delta: 50,
  balanceBefore: 100,
  balanceAfter: 150,
  source: 'admin_adjust',
  reason: '补偿',
  referenceType: null,
  referenceId: null,
  operatorId: '1',
  operatorName: 'admin',
  idempotencyKey: null,
  status: 'applied',
  approvedBy: null,
  approvedByName: null,
  approvedAt: null,
  createdAt: NOW,
}

function makeEntry(overrides: Partial<EconomyLedgerEntity> = {}): EconomyLedgerEntity {
  return {
    id: 5,
    userId: 7,
    currency: 'coins',
    delta: 200000,
    balanceBefore: 100,
    balanceAfter: 200100,
    source: 'admin_adjust',
    reason: '大额补偿',
    operatorId: 1,
    idempotencyKey: null,
    status: 'pending_approval',
    approvedBy: null,
    approvedAt: null,
    ...overrides,
  } as EconomyLedgerEntity
}

function makeService(options: { entry?: EconomyLedgerEntity | null }): {
  service: AdminEconomyService
  manager: { query: jest.Mock; getRepository: jest.Mock }
  dataSource: { query: jest.Mock; transaction: jest.Mock }
  ledger: { apply: jest.Mock }
  audit: { log: jest.Mock }
  ledgerRepo: { create: jest.Mock; save: jest.Mock; createQueryBuilder: jest.Mock }
} {
  const ledgerRepo = {
    create: jest.fn((value: Partial<EconomyLedgerEntity>) => value as EconomyLedgerEntity),
    save: jest.fn(async (value: EconomyLedgerEntity) => ({ ...value, id: value.id ?? 5 })),
    createQueryBuilder: jest.fn(() => {
      const builder: { setLock: jest.Mock; where: jest.Mock; getOne: jest.Mock } = {
        setLock: jest.fn(),
        where: jest.fn(),
        getOne: jest.fn(async () => options.entry ?? null),
      }
      builder.setLock.mockReturnValue(builder)
      builder.where.mockReturnValue(builder)
      return builder
    }),
  }
  const manager = {
    query: jest.fn(async (sql: string) => {
      if (sql.includes('SELECT coins')) {
        return [{ coins: 100, diamonds: 5, stamina: 2 }]
      }
      return undefined
    }),
    getRepository: jest.fn((entity: unknown) =>
      entity === (EconomyLedgerEntity as unknown) ? ledgerRepo : undefined,
    ),
  }
  const dataSource = {
    transaction: jest.fn(
      async (callback: (value: EntityManager) => Promise<unknown>) =>
        callback(manager as unknown as EntityManager),
    ),
    query: jest.fn(async (sql: string) => {
      if (sql.includes('WHERE idempotency_key')) return []
      if (sql.includes('economy_ledger l') && sql.includes('WHERE l.id = $1')) {
        return [LEDGER_ROW]
      }
      return []
    }),
  }
  const ledger = {
    apply: jest.fn(async () => ({
      id: 5,
      status: 'applied',
      balanceBefore: 100,
      balanceAfter: 150,
      idempotent: false,
    })),
  }
  const audit = { log: jest.fn(async () => undefined) }
  const service = new AdminEconomyService(
    dataSource as unknown as DataSource,
    ledger as unknown as EconomyLedgerService,
    audit as unknown as AdminAuditService,
  )
  return { service, manager, dataSource, ledger, audit, ledgerRepo }
}

describe('AdminEconomyService', () => {
  it('applies a small adjustment through the ledger with audit', async () => {
    const ctx = makeService({})
    const view = await ctx.service.adjust(
      7,
      { currency: 'coins', delta: 50, reason: '补偿' },
      OPERATOR,
      META,
    )
    expect(view.id).toBe(5)
    expect(ctx.ledger.apply).toHaveBeenCalledWith(
      ctx.manager,
      expect.objectContaining({ userId: 7, currency: 'coins', delta: 50 }),
    )
    expect(ctx.audit.log).toHaveBeenCalledWith(
      ctx.manager,
      expect.objectContaining({ action: 'economy.adjust' }),
    )
  })

  it('routes large adjustments to pending approval without changing balance', async () => {
    const ctx = makeService({})
    await ctx.service.adjust(
      7,
      { currency: 'coins', delta: 200000, reason: '大额补偿' },
      OPERATOR,
      META,
    )
    expect(ctx.ledger.apply).not.toHaveBeenCalled()
    expect(ctx.ledgerRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'pending_approval', balanceAfter: 200100 }),
    )
    expect(ctx.audit.log).toHaveBeenCalledWith(
      ctx.manager,
      expect.objectContaining({ action: 'economy.adjust_request' }),
    )
  })

  it('applies a pending adjustment when a different admin approves', async () => {
    const entry = makeEntry()
    const ctx = makeService({ entry })
    await ctx.service.approve(5, APPROVER, META)
    expect(ctx.manager.query).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE users SET "coins"'),
      [7, 200100],
    )
    expect(entry).toMatchObject({ status: 'applied', approvedBy: 2 })
    expect(ctx.audit.log).toHaveBeenCalledWith(
      ctx.manager,
      expect.objectContaining({ action: 'economy.approve' }),
    )
  })

  it('rejects self approval and rejects adjustments', async () => {
    const self = makeService({ entry: makeEntry() })
    await expect(self.service.approve(5, OPERATOR, META)).rejects.toMatchObject({
      code: 'ECONOMY_SELF_APPROVAL',
    })

    const entry = makeEntry()
    const ctx = makeService({ entry })
    await ctx.service.reject(5, '金额不合理', APPROVER, META)
    expect(entry.status).toBe('rejected')
    expect(ctx.audit.log).toHaveBeenCalledWith(
      ctx.manager,
      expect.objectContaining({ action: 'economy.reject' }),
    )
  })
})
