import type { ExecutionContext } from '@nestjs/common'
import { HttpException } from '@nestjs/common'
import type { Reflector } from '@nestjs/core'
import type { JwtService } from '@nestjs/jwt'
import type Redis from 'ioredis'
import { RateLimitGuard } from './rate-limit.guard'

const jwtService = {
  verify: jest.fn(() => ({ userId: 1 })),
} as unknown as JwtService

function createContext(): ExecutionContext {
  return {
    getType: () => 'http',
    getHandler: () => ({ name: 'handler' }),
    getClass: () => class TestController {},
    switchToHttp: () => ({
      getRequest: () => ({
        headers: { authorization: 'Bearer test-token' },
        ip: '127.0.0.1',
        method: 'POST',
        route: { path: '/test' },
      }),
    }),
  } as unknown as ExecutionContext
}

describe('RateLimitGuard', () => {
  it('allows requests under the limit', async () => {
    const reflector = {
      getAllAndOverride: jest.fn(() => ({ limit: 2, windowSec: 60 })),
    } as unknown as Reflector
    const redis = {
      status: 'ready',
      eval: jest.fn(async () => 1),
    } as unknown as Redis
    const guard = new RateLimitGuard(reflector, redis, jwtService)
    await expect(guard.canActivate(createContext())).resolves.toBe(true)
  })

  it('rejects requests over the limit with 429', async () => {
    const reflector = {
      getAllAndOverride: jest.fn(() => ({ limit: 2, windowSec: 60 })),
    } as unknown as Reflector
    const redis = {
      status: 'ready',
      eval: jest.fn(async () => 3),
    } as unknown as Redis
    const guard = new RateLimitGuard(reflector, redis, jwtService)
    await expect(guard.canActivate(createContext())).rejects.toBeInstanceOf(
      HttpException,
    )
  })

  it('skips endpoints without metadata', async () => {
    const reflector = {
      getAllAndOverride: jest.fn(() => undefined),
    } as unknown as Reflector
    const redis = { status: 'ready', eval: jest.fn() } as unknown as Redis
    const guard = new RateLimitGuard(reflector, redis, jwtService)
    await expect(guard.canActivate(createContext())).resolves.toBe(true)
  })
})
