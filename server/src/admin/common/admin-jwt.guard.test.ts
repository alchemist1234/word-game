import type { ExecutionContext } from '@nestjs/common'
import type { JwtService } from '@nestjs/jwt'
import type { Repository } from 'typeorm'
import { AdminJwtGuard } from './admin-jwt.guard'
import { AdminException } from './admin-exception'
import type { AdminUserEntity } from '../user/admin-user.entity'
import type { AdminRoleService } from '../role/admin-role.service'
import type { AdminMfaService } from '../mfa/admin-mfa.service'

interface FakeRequest {
  headers?: Record<string, string>
  admin?: {
    id: number
    username: string
    role: string
    roleCodes: string[]
    permissions: string[]
    mfaEnabled: boolean
  }
}

function makeContext(request: FakeRequest): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext
}

function makeAdmin(overrides: Partial<AdminUserEntity> = {}): AdminUserEntity {
  return {
    id: 7,
    username: 'reviewer1',
    displayName: '审核员',
    role: 'reviewer',
    status: 'active',
    tokenVersion: 2,
    passwordHash: 'hash',
    ...overrides,
  } as AdminUserEntity
}

function makeGuard(options: {
  payload?: Record<string, unknown>
  verifyError?: Error
  admin?: AdminUserEntity | null
  permissions?: string[]
  roleCodes?: string[]
  mfaEnabled?: boolean
}): { guard: AdminJwtGuard; repo: { findOne: jest.Mock } } {
  const jwtService = {
    verify: jest.fn(() => {
      if (options.verifyError) throw options.verifyError
      return options.payload ?? {}
    }),
  } as unknown as JwtService
  const repo = {
    findOne: jest.fn(async () => options.admin ?? null),
  }
  const roleService = {
    roleCodesForAdmin: jest.fn(() => options.roleCodes ?? ['reviewer']),
    permissionsForAdmin: jest.fn(() => options.permissions ?? ['word_apply.review']),
  }
  const mfaService = {
    isEnabled: jest.fn(async () => options.mfaEnabled ?? false),
  }
  const guard = new AdminJwtGuard(
    jwtService,
    repo as unknown as Repository<AdminUserEntity>,
    roleService as unknown as AdminRoleService,
    mfaService as unknown as AdminMfaService,
  )
  return { guard, repo }
}

describe('AdminJwtGuard', () => {
  it('rejects requests without a bearer token', async () => {
    const { guard } = makeGuard({})
    await expect(guard.canActivate(makeContext({}))).rejects.toBeInstanceOf(AdminException)
    await expect(
      guard.canActivate(makeContext({ headers: { authorization: 'Basic abc' } })),
    ).rejects.toBeInstanceOf(AdminException)
  })

  it('rejects invalid signatures', async () => {
    const { guard } = makeGuard({ verifyError: new Error('bad signature') })
    await expect(
      guard.canActivate(makeContext({ headers: { authorization: 'Bearer token' } })),
    ).rejects.toBeInstanceOf(AdminException)
  })

  it('rejects player tokens (type !== admin)', async () => {
    const { guard } = makeGuard({
      payload: { sub: 7, type: 'player', ver: 2 },
      admin: makeAdmin(),
    })
    await expect(
      guard.canActivate(makeContext({ headers: { authorization: 'Bearer token' } })),
    ).rejects.toBeInstanceOf(AdminException)
  })

  it('rejects disabled admins', async () => {
    const { guard } = makeGuard({
      payload: { sub: 7, type: 'admin', ver: 2 },
      admin: makeAdmin({ status: 'disabled' }),
    })
    await expect(
      guard.canActivate(makeContext({ headers: { authorization: 'Bearer token' } })),
    ).rejects.toMatchObject({ status: 401 })
  })

  it('rejects tokens whose ver no longer matches token_version', async () => {
    const { guard } = makeGuard({
      payload: { sub: 7, type: 'admin', ver: 1 },
      admin: makeAdmin({ tokenVersion: 2 }),
    })
    await expect(
      guard.canActivate(makeContext({ headers: { authorization: 'Bearer token' } })),
    ).rejects.toBeInstanceOf(AdminException)
  })

  it('attaches RBAC permissions and MFA state on success', async () => {
    const { guard } = makeGuard({
      payload: { sub: 7, type: 'admin', ver: 2 },
      admin: makeAdmin(),
      permissions: ['word_apply.review'],
      roleCodes: ['reviewer'],
      mfaEnabled: true,
    })
    const request: FakeRequest = { headers: { authorization: 'Bearer token' } }
    await expect(guard.canActivate(makeContext(request))).resolves.toBe(true)
    expect(request.admin).toMatchObject({
      id: 7,
      username: 'reviewer1',
      role: 'reviewer',
      roleCodes: ['reviewer'],
      mfaEnabled: true,
    })
    expect(request.admin?.permissions).toEqual(['word_apply.review'])
  })
})
