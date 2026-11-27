import type { ExecutionContext } from '@nestjs/common'
import type { JwtService } from '@nestjs/jwt'
import type { Repository } from 'typeorm'
import { AdminJwtGuard } from './admin-jwt.guard'
import { AdminException } from './admin-exception'
import type { AdminUserEntity } from '../user/admin-user.entity'

interface FakeRequest {
  headers?: Record<string, string>
  admin?: { id: number; username: string; permissions: string[] }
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
  const guard = new AdminJwtGuard(
    jwtService,
    repo as unknown as Repository<AdminUserEntity>,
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

  it('attaches the admin principal on success', async () => {
    const { guard } = makeGuard({
      payload: { sub: 7, type: 'admin', ver: 2 },
      admin: makeAdmin(),
    })
    const request: FakeRequest = { headers: { authorization: 'Bearer token' } }
    await expect(guard.canActivate(makeContext(request))).resolves.toBe(true)
    expect(request.admin).toMatchObject({ id: 7, username: 'reviewer1', role: 'reviewer' })
    expect(request.admin?.permissions).toContain('word_apply.review')
    expect(request.admin?.permissions).not.toContain('admin.manage')
  })
})
