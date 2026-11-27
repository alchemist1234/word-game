import type { DataSource, EntityManager, Repository } from 'typeorm'
import { AdminUserService } from './admin-user.service'
import type { AdminUserEntity } from './admin-user.entity'
import type { AdminPasswordService } from '../auth/admin-password.service'
import type { AdminAuditService } from '../audit/admin-audit.service'
import type { AdminRoleService } from '../role/admin-role.service'
import type { AdminPrincipal } from '../common/admin-principal'

const PRINCIPAL: AdminPrincipal = {
  id: 1,
  username: 'root',
  displayName: '超级管理员',
  role: 'super_admin',
  roleCodes: ['super_admin'],
  permissions: ['admin.manage'],
  mfaEnabled: true,
}

const META = { ip: '10.0.0.1', userAgent: 'jest' }

function makeAdmin(overrides: Partial<AdminUserEntity> = {}): AdminUserEntity {
  return {
    id: 2,
    username: 'reviewer',
    displayName: '审核员',
    role: 'reviewer',
    status: 'active',
    tokenVersion: 0,
    passwordHash: 'hash',
    lastLoginAt: null,
    passwordChangedAt: new Date('2026-01-01T00:00:00Z'),
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  } as AdminUserEntity
}

function makeService(options: {
  admin?: AdminUserEntity | null
  otherSuperAdmins?: number
}): {
  service: AdminUserService
  repo: {
    findOne: jest.Mock
    count: jest.Mock
    create: jest.Mock
    save: jest.Mock
    createQueryBuilder: jest.Mock
  }
  manager: { getRepository: jest.Mock; query: jest.Mock }
  audit: { log: jest.Mock }
  role: { permissionsForAdmin: jest.Mock; refresh: jest.Mock }
} {
  const repo = {
    findOne: jest.fn(async () => options.admin ?? null),
    count: jest.fn(async () => options.otherSuperAdmins ?? 0),
    create: jest.fn((value: Partial<AdminUserEntity>) => makeAdmin(value)),
    save: jest.fn(async (value: AdminUserEntity) => value),
    createQueryBuilder: jest.fn(),
  }
  const manager = {
    getRepository: jest.fn(() => repo),
    query: jest.fn(async (sql: string) => {
      if (sql.includes('COUNT(*)')) {
        return [{ count: options.otherSuperAdmins ?? 0 }]
      }
      if (sql.includes('SELECT id FROM admin_roles')) {
        return [{ id: '1' }]
      }
      return undefined
    }),
  }
  const dataSource = {
    transaction: jest.fn(
      async (callback: (value: EntityManager) => Promise<unknown>) =>
        callback(manager as unknown as EntityManager),
    ),
  }
  const password = {
    hash: jest.fn(async () => 'hashed'),
    verify: jest.fn(async () => true),
  }
  const audit = { log: jest.fn(async () => undefined) }
  const role = {
    permissionsForAdmin: jest.fn(() => ['admin.manage']),
    refresh: jest.fn(async () => undefined),
  }
  const service = new AdminUserService(
    repo as unknown as Repository<AdminUserEntity>,
    dataSource as unknown as DataSource,
    password as unknown as AdminPasswordService,
    audit as unknown as AdminAuditService,
    role as unknown as AdminRoleService,
  )
  return { service, repo, manager, audit, role }
}

describe('AdminUserService', () => {
  it('creates an admin with a hashed password and audits in-transaction', async () => {
    const ctx = makeService({})
    const created = await ctx.service.create(
      {
        username: ' reviewer2 ',
        password: 'abc123456789',
        role: 'reviewer',
        displayName: '审核员二',
      },
      PRINCIPAL,
      META,
    )
    expect(created).toMatchObject({ username: 'reviewer2', role: 'reviewer' })
    expect(ctx.repo.save).toHaveBeenCalledWith(
      expect.objectContaining({ passwordHash: 'hashed', status: 'active' }),
    )
    expect(ctx.audit.log).toHaveBeenCalledWith(
      ctx.manager,
      expect.objectContaining({ action: 'admin_user.create' }),
    )
    const auditEntry = ctx.audit.log.mock.calls[0][1] as { after: Record<string, unknown> }
    expect(auditEntry.after).not.toHaveProperty('password')
    expect(auditEntry.after).not.toHaveProperty('passwordHash')
    expect(ctx.manager.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO admin_user_roles'),
      [expect.any(Number), 1],
    )
    expect(ctx.role.refresh).toHaveBeenCalled()
  })

  it('rejects an unknown role instead of silently clearing bindings', async () => {
    const ctx = makeService({})
    ctx.manager.query.mockImplementationOnce(async () => [])
    await expect(
      ctx.service.create(
        { username: 'newbie', password: 'abc123456789', role: 'reviewer', displayName: 'x' },
        PRINCIPAL,
        META,
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' })
    expect(ctx.role.refresh).not.toHaveBeenCalled()
  })

  it('rejects duplicate usernames', async () => {
    const ctx = makeService({ admin: makeAdmin() })
    await expect(
      ctx.service.create(
        { username: 'reviewer', password: 'abc123456789', role: 'reviewer', displayName: 'x' },
        PRINCIPAL,
        META,
      ),
    ).rejects.toMatchObject({ code: 'ADMIN_USER_EXISTS', status: 409 })
  })

  it('refuses to demote the last active super_admin', async () => {
    const ctx = makeService({
      admin: makeAdmin({ role: 'super_admin' }),
      otherSuperAdmins: 0,
    })
    await expect(
      ctx.service.update(2, { role: 'analyst' }, PRINCIPAL, META),
    ).rejects.toMatchObject({ code: 'LAST_SUPER_ADMIN', status: 409 })
    expect(ctx.manager.query).toHaveBeenCalledWith(
      expect.stringContaining('pg_advisory_xact_lock'),
      [expect.any(Number)],
    )
  })

  it('allows demotion when another active super_admin exists', async () => {
    const ctx = makeService({
      admin: makeAdmin({ role: 'super_admin' }),
      otherSuperAdmins: 1,
    })
    await expect(
      ctx.service.update(2, { role: 'analyst' }, PRINCIPAL, META),
    ).resolves.toMatchObject({ role: 'analyst' })
    expect(ctx.audit.log).toHaveBeenCalledWith(
      ctx.manager,
      expect.objectContaining({ action: 'admin_user.update' }),
    )
    expect(ctx.manager.query).toHaveBeenCalledWith(
      expect.stringContaining('DELETE FROM admin_user_roles'),
      [2, 'super_admin', 'analyst'],
    )
    expect(ctx.manager.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO admin_user_roles'),
      [2, 1],
    )
    expect(ctx.role.refresh).toHaveBeenCalled()
  })

  it('refuses to disable the last active super_admin', async () => {
    const ctx = makeService({
      admin: makeAdmin({ role: 'super_admin' }),
      otherSuperAdmins: 0,
    })
    await expect(ctx.service.disable(2, PRINCIPAL, META)).rejects.toMatchObject({
      code: 'LAST_SUPER_ADMIN',
    })
  })

  it('refuses to disable or re-role the current admin', async () => {
    const ctx = makeService({ admin: makeAdmin({ id: 1 }), otherSuperAdmins: 1 })
    await expect(ctx.service.disable(1, PRINCIPAL, META)).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    })
    await expect(
      ctx.service.update(1, { role: 'analyst' }, PRINCIPAL, META),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' })
  })

  it('does not write or audit an empty PATCH', async () => {
    const ctx = makeService({ admin: makeAdmin() })
    const result = await ctx.service.update(2, {}, PRINCIPAL, META)
    expect(result).toMatchObject({ id: 2, username: 'reviewer' })
    expect(ctx.repo.save).not.toHaveBeenCalled()
    expect(ctx.audit.log).not.toHaveBeenCalled()
  })

  it('disables an admin and bumps token_version so old tokens die', async () => {
    const ctx = makeService({ admin: makeAdmin() })
    const result = await ctx.service.disable(2, PRINCIPAL, META)
    expect(result.status).toBe('disabled')
    expect(ctx.repo.save).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'disabled', tokenVersion: 1 }),
    )
    expect(ctx.audit.log).toHaveBeenCalledWith(
      ctx.manager,
      expect.objectContaining({ action: 'admin_user.disable' }),
    )
  })

  it('bumps token_version on password reset', async () => {
    const ctx = makeService({ admin: makeAdmin({ tokenVersion: 3 }) })
    const result = await ctx.service.resetPassword(2, 'abc123456789', PRINCIPAL, META)
    expect(result).toEqual({ ok: true, tokenVersion: 4 })
    expect(ctx.audit.log).toHaveBeenCalledWith(
      ctx.manager,
      expect.objectContaining({ action: 'admin_user.reset_password' }),
    )
  })

  it('returns 404 for unknown admins', async () => {
    const ctx = makeService({ admin: null })
    await expect(ctx.service.disable(404, PRINCIPAL, META)).rejects.toMatchObject({
      code: 'ADMIN_USER_NOT_FOUND',
      status: 404,
    })
  })
})
