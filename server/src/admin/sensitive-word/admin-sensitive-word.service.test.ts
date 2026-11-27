import type { DataSource, Repository } from 'typeorm'
import { AdminSensitiveWordService } from './admin-sensitive-word.service'
import type { SensitiveWordEntity } from '../../sensitive-word/sensitive-word.entity'
import type { SensitiveWordService } from '../../sensitive-word/sensitive-word.service'
import type { AdminAuditService } from '../audit/admin-audit.service'
import type { AdminPrincipal } from '../common/admin-principal'

const PRINCIPAL: AdminPrincipal = {
  id: 1,
  username: 'admin',
  displayName: '管理员',
  role: 'super_admin',
  roleCodes: ['super_admin'],
  permissions: ['sensitive_word.read', 'sensitive_word.write', 'sensitive_word.refresh'],
  mfaEnabled: true,
}

const META = { ip: '10.0.0.1', userAgent: 'jest' }

function makeEntity(overrides: Partial<SensitiveWordEntity> = {}): SensitiveWordEntity {
  return {
    id: 5,
    word: '加微信',
    category: 'ad',
    enabled: true,
    note: null,
    createdBy: 1,
    createdAt: new Date('2026-11-01T00:00:00Z'),
    updatedAt: new Date('2026-11-01T00:00:00Z'),
    ...overrides,
  } as SensitiveWordEntity
}

function makeService(row: SensitiveWordEntity | null = null): {
  service: AdminSensitiveWordService
  repo: {
    findOne: jest.Mock
    create: jest.Mock
    save: jest.Mock
    delete: jest.Mock
  }
  manager: { getRepository: jest.Mock }
  index: { refresh: jest.Mock }
  audit: { log: jest.Mock }
} {
  const repo = {
    findOne: jest.fn(async () => row),
    create: jest.fn((value: Partial<SensitiveWordEntity>) => makeEntity(value)),
    save: jest.fn(async (value: SensitiveWordEntity) => value),
    delete: jest.fn(async () => ({ affected: 1 })),
  }
  const manager = { getRepository: jest.fn(() => repo) }
  const dataSource = {
    transaction: jest.fn(
      async (callback: (value: typeof manager) => Promise<unknown>) => callback(manager),
    ),
  }
  const index = { refresh: jest.fn(async () => 11) }
  const audit = { log: jest.fn(async () => undefined) }
  const service = new AdminSensitiveWordService(
    repo as unknown as Repository<SensitiveWordEntity>,
    dataSource as unknown as DataSource,
    index as unknown as SensitiveWordService,
    audit as unknown as AdminAuditService,
  )
  return { service, repo, manager, index, audit }
}

describe('AdminSensitiveWordService', () => {
  it('creates a trimmed word and audits in-transaction before refreshing', async () => {
    const ctx = makeService()
    const created = await ctx.service.create(
      { word: '  刷单  ', category: 'ad' },
      PRINCIPAL,
      META,
    )
    expect(created.word).toBe('刷单')
    expect(ctx.index.refresh).toHaveBeenCalledTimes(1)
    expect(ctx.audit.log).toHaveBeenCalledWith(
      ctx.manager,
      expect.objectContaining({ action: 'sensitive_word.create', targetId: '5' }),
    )
  })

  it('normalizes an empty note to NULL', async () => {
    const ctx = makeService()
    const created = await ctx.service.create(
      { word: '刷单', category: 'ad', note: '   ' },
      PRINCIPAL,
      META,
    )
    expect(created.note).toBeNull()
  })

  it('rejects blank and duplicate words', async () => {
    const blank = makeService()
    await expect(
      blank.service.create({ word: '   ', category: 'ad' }, PRINCIPAL, META),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED', status: 400 })

    const duplicated = makeService(makeEntity())
    await expect(
      duplicated.service.create({ word: '加微信', category: 'ad' }, PRINCIPAL, META),
    ).rejects.toMatchObject({ code: 'SENSITIVE_WORD_EXISTS', status: 409 })
  })

  it('maps a unique violation to SENSITIVE_WORD_EXISTS', async () => {
    const ctx = makeService()
    ctx.repo.save.mockRejectedValueOnce(Object.assign(new Error('duplicate'), { code: '23505' }))
    await expect(
      ctx.service.create({ word: '刷单', category: 'ad' }, PRINCIPAL, META),
    ).rejects.toMatchObject({ code: 'SENSITIVE_WORD_EXISTS' })
  })

  it('uses enable/disable actions for a pure toggle', async () => {
    const ctx = makeService(makeEntity({ enabled: true }))
    const updated = await ctx.service.update(5, { enabled: false }, PRINCIPAL, META)
    expect(updated.enabled).toBe(false)
    expect(ctx.index.refresh).toHaveBeenCalledTimes(1)
    expect(ctx.audit.log).toHaveBeenCalledWith(
      ctx.manager,
      expect.objectContaining({ action: 'sensitive_word.disable' }),
    )
  })

  it('uses the update action when category or note changes', async () => {
    const ctx = makeService(makeEntity())
    await ctx.service.update(5, { category: 'abuse' }, PRINCIPAL, META)
    expect(ctx.audit.log).toHaveBeenCalledWith(
      ctx.manager,
      expect.objectContaining({ action: 'sensitive_word.update' }),
    )
  })

  it('skips writes, audit and refresh when nothing changes', async () => {
    const ctx = makeService(makeEntity())
    await ctx.service.update(5, { enabled: true }, PRINCIPAL, META)
    expect(ctx.repo.save).not.toHaveBeenCalled()
    expect(ctx.audit.log).not.toHaveBeenCalled()
    expect(ctx.index.refresh).not.toHaveBeenCalled()
  })

  it('deletes and refreshes the index', async () => {
    const ctx = makeService(makeEntity())
    const result = await ctx.service.remove(5, PRINCIPAL, META)
    expect(result).toEqual({ ok: true })
    expect(ctx.repo.delete).toHaveBeenCalledWith(5)
    expect(ctx.index.refresh).toHaveBeenCalledTimes(1)
    expect(ctx.audit.log).toHaveBeenCalledWith(
      ctx.manager,
      expect.objectContaining({ action: 'sensitive_word.delete' }),
    )
  })

  it('returns 404 for a missing word', async () => {
    const ctx = makeService(null)
    await expect(ctx.service.update(404, { enabled: false }, PRINCIPAL, META)).rejects.toMatchObject({
      code: 'SENSITIVE_WORD_NOT_FOUND',
      status: 404,
    })
  })

  it('propagates explicit refresh failures without writing an audit', async () => {
    const ctx = makeService(makeEntity())
    ctx.index.refresh.mockRejectedValueOnce(new Error('db down'))
    await expect(ctx.service.refresh(PRINCIPAL, META)).rejects.toThrow('db down')
    expect(ctx.audit.log).not.toHaveBeenCalled()
  })
})
