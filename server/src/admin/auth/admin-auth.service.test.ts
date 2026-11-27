import type { DataSource, Repository } from 'typeorm'
import {
  AdminAuthService,
  type AdminLoginResponse,
  type AdminLoginResult,
} from './admin-auth.service'
import type { AdminUserEntity } from '../user/admin-user.entity'
import type { AdminPasswordService } from './admin-password.service'
import type { AdminTokenService } from './admin-token.service'
import type { AdminAuditService } from '../audit/admin-audit.service'
import type { AdminLoginLimiter } from '../common/admin-login-limiter'
import type { AdminRoleService } from '../role/admin-role.service'
import type { AdminMfaService } from '../mfa/admin-mfa.service'
import { permissionsForRole } from '../common/admin-permissions'
import { adminErrors } from '../common/admin-exception'
import type { AdminPrincipal } from '../common/admin-principal'

const META = { ip: '10.0.0.1', userAgent: 'jest' }
const PRINCIPAL: AdminPrincipal = {
  id: 1,
  username: 'admin',
  displayName: '管理员',
  role: 'super_admin',
  roleCodes: ['super_admin'],
  permissions: permissionsForRole('super_admin'),
  mfaEnabled: true,
}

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

function expectLogin(result: AdminLoginResponse): AdminLoginResult {
  if ('mfaRequired' in result) throw new Error('unexpected MFA challenge')
  return result
}

function makeService(options: {
  admin?: AdminUserEntity | null
  passwordMatches?: boolean
  windowAllowed?: boolean
  locked?: boolean
  lockedAfterFailure?: boolean
  mfaEnabled?: boolean
  recoveryCodesLeft?: number
  verifyMethod?: 'totp' | 'recovery'
  verifyError?: Error
}): {
  service: AdminAuthService
  manager: { getRepository: jest.Mock }
  repo: {
    findOne: jest.Mock
    update: jest.Mock
    save: jest.Mock
    createQueryBuilder: jest.Mock
  }
  password: { verify: jest.Mock; hash: jest.Mock }
  token: { sign: jest.Mock; signMfaTicket: jest.Mock; verifyMfaTicket: jest.Mock }
  audit: { log: jest.Mock }
  limiter: {
    consumeWindow: jest.Mock
    isLocked: jest.Mock
    recordFailure: jest.Mock
    clear: jest.Mock
    claimOnce: jest.Mock
  }
  role: { roleCodesForAdmin: jest.Mock; permissionsForAdmin: jest.Mock }
  mfa: {
    isEnabled: jest.Mock
    status: jest.Mock
    beginSetup: jest.Mock
    enable: jest.Mock
    verifyForLogin: jest.Mock
    verifyTotpOnly: jest.Mock
    disable: jest.Mock
    regenerateRecoveryCodes: jest.Mock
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
  const token = {
    sign: jest.fn(() => 'signed-token'),
    signMfaTicket: jest.fn(() => 'mfa-ticket'),
    verifyMfaTicket: jest.fn(() => ({ sub: 1, type: 'admin-mfa', ver: 0 })),
  }
  const audit = { log: jest.fn(async () => undefined) }
  const limiter = {
    consumeWindow: jest.fn(async () => options.windowAllowed ?? true),
    isLocked: jest.fn(async () => options.locked ?? false),
    recordFailure: jest.fn(async () => options.lockedAfterFailure ?? false),
    clear: jest.fn(async () => undefined),
    claimOnce: jest.fn(async () => true),
  }
  const role = {
    roleCodesForAdmin: jest.fn(() => ['super_admin']),
    permissionsForAdmin: jest.fn(() => permissionsForRole('super_admin')),
  }
  const mfa = {
    isEnabled: jest.fn(async () => options.mfaEnabled ?? false),
    status: jest.fn(async () => ({
      enabled: options.mfaEnabled ?? false,
      enabledAt: options.mfaEnabled ? new Date('2026-11-01T00:00:00Z') : null,
      recoveryCodesLeft: options.recoveryCodesLeft ?? 10,
    })),
    beginSetup: jest.fn(async () => ({
      secret: 'SECRET',
      otpauthUri: 'otpauth://totp/x',
      recoveryCodes: ['ABCD-EFGH'],
    })),
    enable: jest.fn(async () => undefined),
    verifyForLogin: jest.fn(async () => {
      if (options.verifyError) throw options.verifyError
      const method = options.verifyMethod ?? 'totp'
      return {
        method,
        recoveryCodesLeft: options.recoveryCodesLeft ?? 10,
        totpStep: method === 'totp' ? 5_800_000 : undefined,
      }
    }),
    verifyTotpOnly: jest.fn(async () => undefined),
    disable: jest.fn(async () => undefined),
    regenerateRecoveryCodes: jest.fn(async () => ['NEW1-CODE']),
  }

  const service = new AdminAuthService(
    repo as unknown as Repository<AdminUserEntity>,
    dataSource as unknown as DataSource,
    password as unknown as AdminPasswordService,
    token as unknown as AdminTokenService,
    audit as unknown as AdminAuditService,
    limiter as unknown as AdminLoginLimiter,
    role as unknown as AdminRoleService,
    mfa as unknown as AdminMfaService,
  )
  return {
    service,
    manager,
    repo,
    password,
    token,
    audit,
    limiter,
    role,
    mfa,
  }
}

describe('AdminAuthService', () => {
  it('logs in an active admin and returns a token', async () => {
    const ctx = makeService({})
    const result = expectLogin(await ctx.service.login('admin', 'abc123456789', META))
    expect(result.token).toBe('signed-token')
    expect(result.admin).toMatchObject({ username: 'admin', role: 'super_admin' })
    expect(result.admin.permissions).toContain('admin.manage')
    expect(result.admin.mfaEnabled).toBe(false)
    expect(ctx.limiter.clear).toHaveBeenCalledWith(
      'admin_login_fail:user:admin',
      'admin_lock:user:admin',
    )
    expect(ctx.audit.log).toHaveBeenCalledWith(
      null,
      expect.objectContaining({ action: 'auth.login.success', adminId: 1 }),
    )
  })

  it('returns an MFA challenge instead of a token when MFA is enabled', async () => {
    const ctx = makeService({ mfaEnabled: true })
    const result = await ctx.service.login('admin', 'abc123456789', META)
    expect(result).toEqual({ mfaRequired: true, mfaTicket: 'mfa-ticket' })
    expect(ctx.token.sign).not.toHaveBeenCalled()
    expect(ctx.token.signMfaTicket).toHaveBeenCalledWith({ id: 1, tokenVersion: 0 })
  })

  it('returns INVALID_CREDENTIALS for an unknown user and still burns a hash compare', async () => {
    const ctx = makeService({ admin: null })
    await expect(
      ctx.service.login('ghost', 'abc123456789', META),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' })
    expect(ctx.password.verify).toHaveBeenCalled()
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

  it('verifies the MFA ticket and issues the real token', async () => {
    const ctx = makeService({ mfaEnabled: true })
    const result = await ctx.service.verifyMfaLogin('ticket', '123456', META)
    expect(result.token).toBe('signed-token')
    expect(ctx.token.verifyMfaTicket).toHaveBeenCalledWith('ticket')
    expect(ctx.mfa.verifyForLogin).toHaveBeenCalledWith(ctx.manager, 1, '123456')
    expect(ctx.limiter.claimOnce).toHaveBeenCalledWith(
      'admin_mfa_step:1:5800000',
      90,
    )
    expect(ctx.audit.log).toHaveBeenCalledWith(
      null,
      expect.objectContaining({ action: 'auth.login.success', note: 'MFA' }),
    )
  })

  it('audits MFA failures and rejects the code', async () => {
    const ctx = makeService({
      mfaEnabled: true,
      verifyError: adminErrors.invalidMfaCode(),
    })
    await expect(
      ctx.service.verifyMfaLogin('ticket', '000000', META),
    ).rejects.toMatchObject({ code: 'INVALID_MFA_CODE' })
    expect(ctx.audit.log).toHaveBeenCalledWith(
      null,
      expect.objectContaining({ action: 'auth.mfa.failed' }),
    )
    expect(ctx.token.sign).not.toHaveBeenCalled()
  })

  it('audits recovery code usage in the same transaction', async () => {
    const ctx = makeService({ mfaEnabled: true, verifyMethod: 'recovery' })
    await ctx.service.verifyMfaLogin('ticket', 'ABCD-EFGH', META)
    expect(ctx.audit.log).toHaveBeenCalledWith(
      ctx.manager,
      expect.objectContaining({ action: 'auth.mfa.recovery_used' }),
    )
  })

  it('rejects a replayed TOTP step', async () => {
    const ctx = makeService({ mfaEnabled: true })
    // 第一次是票据消费，第二次是时间步消费
    ctx.limiter.claimOnce.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    await expect(
      ctx.service.verifyMfaLogin('ticket', '123456', META),
    ).rejects.toMatchObject({ code: 'INVALID_MFA_CODE' })
    expect(ctx.audit.log).toHaveBeenCalledWith(
      null,
      expect.objectContaining({ action: 'auth.mfa.failed', note: '验证码重放' }),
    )
  })

  it('rejects a replayed MFA ticket', async () => {
    const ctx = makeService({ mfaEnabled: true })
    ctx.limiter.claimOnce.mockResolvedValueOnce(false)
    await expect(
      ctx.service.verifyMfaLogin('ticket', '123456', META),
    ).rejects.toMatchObject({ code: 'INVALID_MFA_TICKET' })
  })

  it('reports MFA status with the policy requirement', async () => {
    const ctx = makeService({ mfaEnabled: false })
    const status = await ctx.service.mfaStatus(PRINCIPAL)
    expect(status).toMatchObject({ enabled: false, required: true })
  })

  it('requires the current password before enabling MFA', async () => {
    const ctx = makeService({})
    const result = await ctx.service.enableMfa(PRINCIPAL, 'abc123456789', '123456', META)
    expect(ctx.password.verify).toHaveBeenCalledWith(
      'abc123456789',
      expect.anything(),
    )
    expect(ctx.mfa.enable).toHaveBeenCalledWith(ctx.manager, 1, '123456')
    expect(result).toMatchObject({ enabled: false })
    expect(ctx.audit.log).toHaveBeenCalledWith(
      ctx.manager,
      expect.objectContaining({ action: 'auth.mfa.enable' }),
    )
  })

  it('audits and rate-limits failed code attempts when disabling MFA', async () => {
    const ctx = makeService({})
    ctx.mfa.verifyTotpOnly.mockRejectedValueOnce(adminErrors.invalidMfaCode())
    await expect(
      ctx.service.disableMfa(PRINCIPAL, 'abc123456789', '000000', META),
    ).rejects.toMatchObject({ code: 'INVALID_MFA_CODE' })
    expect(ctx.limiter.recordFailure).toHaveBeenCalledWith(
      'admin_mfa_manage_fail:user:1',
      'admin_mfa_manage_lock:user:1',
    )
    expect(ctx.audit.log).toHaveBeenCalledWith(
      null,
      expect.objectContaining({ action: 'auth.mfa.failed' }),
    )
  })

  it('creates the MFA secret inside a transaction with an audit entry', async () => {
    const ctx = makeService({})
    const setup = await ctx.service.beginMfaSetup(PRINCIPAL, META)
    expect(setup.secret).toBe('SECRET')
    expect(ctx.audit.log).toHaveBeenCalledWith(
      ctx.manager,
      expect.objectContaining({ action: 'auth.mfa.setup' }),
    )
  })

  it('requires password + TOTP before disabling MFA', async () => {
    const ctx = makeService({})
    await ctx.service.disableMfa(PRINCIPAL, 'abc123456789', '123456', META)
    expect(ctx.mfa.verifyTotpOnly).toHaveBeenCalledWith(1, '123456')
    expect(ctx.mfa.disable).toHaveBeenCalledWith(ctx.manager, 1)
    expect(ctx.audit.log).toHaveBeenCalledWith(
      ctx.manager,
      expect.objectContaining({ action: 'auth.mfa.disable' }),
    )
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
  })
})
