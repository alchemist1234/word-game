import type { DataSource, Repository } from 'typeorm'
import { AdminAuthService } from './admin-auth.service'
import type { AdminUserEntity } from '../user/admin-user.entity'
import type { AdminPasswordService } from './admin-password.service'
import type { AdminTokenService } from './admin-token.service'
import type { AdminAuditService } from '../audit/admin-audit.service'
import type { AdminLoginLimiter } from '../common/admin-login-limiter'

const META = { ip: '10.0.0.1', userAgent: 'jest' }

function makeAdmin(overrides: Partial<AdminUserEntity> = {}): AdminUserEntity {
  return {
    id: 1,
    username: 'admin',
    displayName: '管理员',
    role: 'super_admin',
    status: 'active',
    tokenVersion: 0,
    passwordHash: 'stored-hash',
    lastLoginAt: null,
    passwordChangedAt: new Date('2026-01-01T00:00:00Z'),
    createdAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  } as AdminUserEntity
}

function makeService(options: {
  admin?: AdminUserEntity | null
  passwordMatches?: boolean
  windowAllowed?: boolean
  locked?: boolean
  lockedAfterFailure?: boolean
}): {
  service: AdminAuthService
  admin: AdminUserEntity | null
  repo: {
    findOne: jest.Mock
    update: jest.Mock
    save: jest.Mock
    createQueryBuilder: jest.Mock
  }
  manager: { getRepository: jest.Mock }
  password: { verify: jest.Mock; hash: jest.Mock }
  token: { sign: jest.Mock }
  audit: { log: jest.Mock }
  limiter: {
    consumeWindow: jest.Mock
    isLocked: jest.Mock
    recordFailure: jest.Mock
    clear: jest.Mock
  }
} {
  const admin = options.admin === undefined ? makeAdmin() : options.admin
  const save = jest.fn(async (value: AdminUserEntity) => value)
  const queryBuilder: Record<string, jest.Mock> = {}
  queryBuilder.addSelect = jest.fn(() => queryBuilder)
  queryBuilder.where = jest.fn(() => queryBuilder)
  queryBuilder.getOne = jest.fn(async () => admin)
  const repo = {
    findOne: jest.fn(async () => admin),
    update: jest.fn(async () => ({ affected: 1 })),
    save,
    createQueryBuilder: jest.fn(() => queryBuilder),
  }
  const manager = {
    getRepository: jest.fn(() => ({ save })),
  }
  const dataSource = {
    transaction: jest.fn(
      async (callback: (value: typeof manager) => Promise<unknown>) => callback(manager),
    ),
  }
  const password = {
    verify: jest.fn(async () => options.passwordMatches ?? true),
    hash: jest.fn(async () => 'new-hash'),
  }
  const token = { sign: jest.fn(() => 'signed-token') }
  const audit = { log: jest.fn(async () => undefined) }
  const limiter = {
    consumeWindow: jest.fn(async () => options.windowAllowed ?? true),
    isLocked: jest.fn(async () => options.locked ?? false),
    recordFailure: jest.fn(async () => options.lockedAfterFailure ?? false),
    clear: jest.fn(async () => undefined),
  }
  const service = new AdminAuthService(
    repo as unknown as Repository<AdminUserEntity>,
    dataSource as unknown as DataSource,
    password as unknown as AdminPasswordService,
    token as unknown as AdminTokenService,
    audit as unknown as AdminAuditService,
    limiter as unknown as AdminLoginLimiter,
  )
  return { service, admin, repo, manager, password, token, audit, limiter }
}

describe('AdminAuthService', () => {
  it('logs in an active admin and returns a token', async () => {
    const ctx = makeService({})
    const result = await ctx.service.login('admin', 'abc123456789', META)
    expect(result.token).toBe('signed-token')
    expect(result.admin).toMatchObject({ username: 'admin', role: 'super_admin' })
    expect(result.admin.permissions).toContain('admin.manage')
    expect(ctx.limiter.clear).toHaveBeenCalledWith(
      'admin_login_fail:user:admin',
      'admin_lock:user:admin',
    )
    expect(ctx.repo.update).toHaveBeenCalledWith(1, { lastLoginAt: expect.any(Date) })
    expect(ctx.audit.log).toHaveBeenCalledWith(
      null,
      expect.objectContaining({ action: 'auth.login.success', adminId: 1 }),
    )
  })

  it('returns INVALID_CREDENTIALS for an unknown user and still burns a hash compare', async () => {
    const ctx = makeService({ admin: null })
    await expect(
      ctx.service.login('ghost', 'abc123456789', META),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' })
    expect(ctx.password.verify).toHaveBeenCalled()
    expect(ctx.password.hash).toHaveBeenCalled()
    expect(ctx.audit.log).toHaveBeenCalledWith(
      null,
      expect.objectContaining({ action: 'auth.login.failed', actorName: 'ghost', adminId: null }),
    )
  })

  it('returns ADMIN_DISABLED only after the password matched', async () => {
    const ctx = makeService({ admin: makeAdmin({ status: 'disabled' }) })
    await expect(
      ctx.service.login('admin', 'abc123456789', META),
    ).rejects.toMatchObject({ code: 'ADMIN_DISABLED', status: 403 })
    expect(ctx.limiter.recordFailure).not.toHaveBeenCalled()
    expect(ctx.token.sign).not.toHaveBeenCalled()
  })

  it('does not reveal disabled accounts when the password is wrong', async () => {
    const ctx = makeService({
      admin: makeAdmin({ status: 'disabled' }),
      passwordMatches: false,
    })
    await expect(
      ctx.service.login('admin', 'wrong-password', META),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS', status: 401 })
    expect(ctx.limiter.recordFailure).toHaveBeenCalledWith(
      'admin_login_fail:user:admin',
      'admin_lock:user:admin',
    )
  })

  it('records a failure and rejects a wrong password', async () => {
    const ctx = makeService({ passwordMatches: false })
    await expect(
      ctx.service.login('admin', 'wrong-password', META),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' })
    expect(ctx.limiter.recordFailure).toHaveBeenCalledWith(
      'admin_login_fail:user:admin',
      'admin_lock:user:admin',
    )
    expect(ctx.token.sign).not.toHaveBeenCalled()
  })

  it('rejects locked accounts before querying the admin table', async () => {
    const ctx = makeService({ locked: true })
    await expect(
      ctx.service.login('admin', 'abc123456789', META),
    ).rejects.toMatchObject({ code: 'RATE_LIMITED', status: 429 })
    expect(ctx.repo.createQueryBuilder).not.toHaveBeenCalled()
  })

  it('rejects when the per-IP or per-user window is exhausted', async () => {
    const ctx = makeService({ windowAllowed: false })
    await expect(
      ctx.service.login('admin', 'abc123456789', META),
    ).rejects.toMatchObject({ code: 'RATE_LIMITED' })
  })

  it('changes the password in a transaction and bumps token_version', async () => {
    const ctx = makeService({})
    const result = await ctx.service.changePassword(1, 'abc123456789', 'newpass12345', META)
    expect(result).toEqual({ ok: true, reloginRequired: true })
    expect(ctx.repo.save).toHaveBeenCalledWith(
      expect.objectContaining({ passwordHash: 'new-hash', tokenVersion: 1 }),
    )
    expect(ctx.audit.log).toHaveBeenCalledWith(
      ctx.manager,
      expect.objectContaining({ action: 'auth.password.change' }),
    )
    expect(ctx.limiter.clear).toHaveBeenCalledWith(
      'admin_changepwd_fail:user:1',
      'admin_changepwd_lock:user:1',
    )
  })

  it('rejects change-password when the old password is wrong and counts the failure', async () => {
    const ctx = makeService({ passwordMatches: false })
    await expect(
      ctx.service.changePassword(1, 'wrong', 'newpass12345', META),
    ).rejects.toMatchObject({ code: 'INVALID_PASSWORD', status: 400 })
    expect(ctx.repo.save).not.toHaveBeenCalled()
    expect(ctx.limiter.recordFailure).toHaveBeenCalledWith(
      'admin_changepwd_fail:user:1',
      'admin_changepwd_lock:user:1',
    )
  })

  it('rate limits change-password attempts', async () => {
    const ctx = makeService({ windowAllowed: false })
    await expect(
      ctx.service.changePassword(1, 'abc123456789', 'newpass12345', META),
    ).rejects.toMatchObject({ code: 'RATE_LIMITED', status: 429 })
    expect(ctx.repo.createQueryBuilder).not.toHaveBeenCalled()
  })
})
