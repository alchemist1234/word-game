import type { ExecutionContext } from '@nestjs/common'
import type { JwtService } from '@nestjs/jwt'
import { JwtAuthGuard } from './jwt.guard'
import type { UserStateService, UserState } from '../user/user-state.service'

interface FakeRequest {
  headers?: Record<string, string>
  user?: { userId: number; platform: string }
}

function makeContext(request: FakeRequest): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext
}

function makeGuard(options: {
  payload?: Record<string, unknown>
  verifyError?: Error
  state?: Partial<UserState>
}): JwtAuthGuard {
  const jwtService = {
    verify: jest.fn(() => {
      if (options.verifyError) throw options.verifyError
      return options.payload ?? { userId: 7, platform: 'h5', ver: 0 }
    }),
  } as unknown as JwtService
  const userState = {
    getState: jest.fn(async () => ({
      exists: true,
      tokenVersion: 0,
      banned: false,
      loginBlocked: false,
      bannedUntil: null,
      ...options.state,
    })),
  } as unknown as UserStateService
  return new JwtAuthGuard(jwtService, userState)
}

describe('JwtAuthGuard (player)', () => {
  it('rejects missing or invalid tokens', async () => {
    await expect(makeGuard({}).canActivate(makeContext({}))).rejects.toMatchObject({
      status: 401,
    })
    await expect(
      makeGuard({ verifyError: new Error('bad') }).canActivate(
        makeContext({ headers: { authorization: 'Bearer x' } }),
      ),
    ).rejects.toMatchObject({ status: 401 })
  })

  it('rejects unknown users', async () => {
    await expect(
      makeGuard({ state: { exists: false } }).canActivate(
        makeContext({ headers: { authorization: 'Bearer x' } }),
      ),
    ).rejects.toMatchObject({ status: 401 })
  })

  it('rejects banned users with 403', async () => {
    await expect(
      makeGuard({ state: { banned: true } }).canActivate(
        makeContext({ headers: { authorization: 'Bearer x' } }),
      ),
    ).rejects.toMatchObject({ status: 403 })
  })

  it('rejects tokens whose ver is older than tokenVersion', async () => {
    await expect(
      makeGuard({
        payload: { userId: 7, platform: 'h5', ver: 1 },
        state: { tokenVersion: 2 },
      }).canActivate(makeContext({ headers: { authorization: 'Bearer x' } })),
    ).rejects.toMatchObject({ status: 401 })
  })

  it('accepts legacy tokens without ver when tokenVersion is 0', async () => {
    const request: FakeRequest = { headers: { authorization: 'Bearer x' } }
    await expect(
      makeGuard({ payload: { userId: 7, platform: 'h5' } }).canActivate(
        makeContext(request),
      ),
    ).resolves.toBe(true)
    expect(request.user).toEqual({ userId: 7, platform: 'h5' })
  })
})
