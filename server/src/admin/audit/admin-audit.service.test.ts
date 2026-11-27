import type { DataSource, Repository } from 'typeorm'
import {
  AdminAuditService,
  redactAuditPayload,
  redactAuditValue,
} from './admin-audit.service'
import type { AdminAuditEntity } from './admin-audit.entity'

function makeService(rows: AdminAuditEntity[] = []): {
  service: AdminAuditService
  dataSource: { query: jest.Mock }
  queryBuilder: Record<string, jest.Mock>
} {
  const dataSource = { query: jest.fn(async () => undefined) }
  const queryBuilder: Record<string, jest.Mock> = {}
  queryBuilder.andWhere = jest.fn(() => queryBuilder)
  queryBuilder.orderBy = jest.fn(() => queryBuilder)
  queryBuilder.addOrderBy = jest.fn(() => queryBuilder)
  queryBuilder.skip = jest.fn(() => queryBuilder)
  queryBuilder.take = jest.fn(() => queryBuilder)
  queryBuilder.getManyAndCount = jest.fn(async () => [rows, rows.length])
  const repo = { createQueryBuilder: jest.fn(() => queryBuilder) }
  const service = new AdminAuditService(
    repo as unknown as Repository<AdminAuditEntity>,
    dataSource as unknown as DataSource,
  )
  return { service, dataSource, queryBuilder }
}

function makeAuditRow(overrides: Partial<AdminAuditEntity> = {}): AdminAuditEntity {
  return {
    id: 1,
    adminId: 9,
    actorName: 'admin',
    action: 'word_apply.approve',
    targetType: 'word_apply',
    targetId: '春暖花开',
    before: { status: 'pending' },
    after: { status: 'approved' },
    note: null,
    ip: '10.0.0.1',
    userAgent: 'jest',
    createdAt: new Date('2026-11-01T00:00:00Z'),
    ...overrides,
  } as AdminAuditEntity
}

describe('redactAuditValue', () => {
  it('drops credentials and masks phone numbers', () => {
    expect(
      redactAuditPayload({
        username: 'admin',
        password: 'plain-text',
        token: 'jwt',
        phone: '13812345678',
        nested: { passwordHash: 'x', nickname: '玩家' },
      }),
    ).toEqual({
      username: 'admin',
      password: '[redacted]',
      token: '[redacted]',
      phone: '138****5678',
      nested: { passwordHash: '[redacted]', nickname: '玩家' },
    })
  })

  it('truncates long strings and caps array size', () => {
    const long = 'x'.repeat(600)
    expect(redactAuditValue(long)).toHaveLength(500)
    const array = Array.from({ length: 80 }, (_, index) => index)
    expect((redactAuditValue(array) as unknown[]).length).toBe(50)
  })

  it('returns null for empty payloads', () => {
    expect(redactAuditPayload(null)).toBeNull()
    expect(redactAuditPayload(undefined)).toBeNull()
  })
})

describe('AdminAuditService', () => {
  it('writes JSON payloads with redaction applied', async () => {
    const { service, dataSource } = makeService()
    await service.log(null, {
      adminId: 1,
      actorName: 'admin',
      action: 'admin_user.create',
      targetType: 'admin_user',
      targetId: '5',
      after: { username: 'newadmin', password: 'should-not-leak', phone: '13900001234' },
      ip: '10.0.0.1',
      userAgent: 'jest',
    })
    expect(dataSource.query).toHaveBeenCalledTimes(1)
    const args = dataSource.query.mock.calls[0] as [string, unknown[]]
    const after = JSON.parse(String(args[1][6])) as Record<string, unknown>
    expect(after.password).toBe('[redacted]')
    expect(after.phone).toBe('139****1234')
  })

  it('pages and re-redacts stored payloads on read', async () => {
    const { service, queryBuilder } = makeService([
      makeAuditRow({ after: { status: 'approved', phone: '13812345678' } }),
    ])
    const result = await service.list({ page: 2, pageSize: 10 })
    expect(result).toMatchObject({ total: 1, page: 2, pageSize: 10 })
    expect(queryBuilder.skip).toHaveBeenCalledWith(10)
    expect(queryBuilder.take).toHaveBeenCalledWith(10)
    expect(result.list[0]).toMatchObject({
      id: 1,
      adminId: 9,
      action: 'word_apply.approve',
      after: { status: 'approved', phone: '138****5678' },
    })
  })

  it('filters by action, target and CST date range', async () => {
    const { service, queryBuilder } = makeService([makeAuditRow()])
    await service.list({
      page: 1,
      pageSize: 20,
      adminId: 9,
      action: 'word_apply.approve',
      targetType: 'word_apply',
      dateFrom: '2026-11-01',
      dateTo: '2026-11-02',
    })
    const calls = queryBuilder.andWhere.mock.calls as Array<[string, Record<string, unknown>]>
    const params = calls.map(([, value]) => value)
    expect(params).toEqual(
      expect.arrayContaining([
        { adminId: 9 },
        { action: 'word_apply.approve' },
        { targetType: 'word_apply' },
      ]),
    )
    const rangeParams = calls
      .filter(([sql]) => sql.includes('createdAt'))
      .map(([, value]) => value)
    expect(rangeParams).toHaveLength(2)
    expect(rangeParams[0].from).toEqual(new Date('2026-10-31T16:00:00.000Z'))
    expect(rangeParams[1].to).toEqual(new Date('2026-11-02T16:00:00.000Z'))
  })
})
