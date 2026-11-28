import { ForbiddenException } from '@nestjs/common'
import type { Repository } from 'typeorm'
import type Redis from 'ioredis'
import { UserStateService } from './user-state.service'
import type { UserEntity } from './user.entity'
import type { UserRestrictionEntity } from './user-restriction.entity'

function makeService(options: {
  user?: Partial<UserEntity> | null
  restrictions?: Array<{ type: string; endsAt: Date | null }>
  cached?: string | null
}): {
  service: UserStateService
  redis: { get: jest.Mock; set: jest.Mock; del: jest.Mock; status: string }
} {
  const userRepo = {
    findOne: jest.fn(async () =>
      options.user === null ? null : ({ id: 7, tokenVersion: 3, ...options.user } as UserEntity),
    ),
  }
  const queryBuilder: Record<string, jest.Mock> = {}
  queryBuilder.select = jest.fn(() => queryBuilder)
  queryBuilder.addSelect = jest.fn(() => queryBuilder)
  queryBuilder.where = jest.fn(() => queryBuilder)
  queryBuilder.andWhere = jest.fn(() => queryBuilder)
  queryBuilder.groupBy = jest.fn(() => queryBuilder)
  queryBuilder.getRawMany = jest.fn(async () => options.restrictions ?? [])
  const restrictionRepo = { createQueryBuilder: jest.fn(() => queryBuilder) }
  const redis = {
    status: 'ready',
    get: jest.fn(async () => options.cached ?? null),
    set: jest.fn(async () => 'OK'),
    del: jest.fn(async () => 1),
  }
  const service = new UserStateService(
    userRepo as unknown as Repository<UserEntity>,
    restrictionRepo as unknown as Repository<UserRestrictionEntity>,
    redis as unknown as Redis,
  )
  return { service, redis }
}

describe('UserStateService', () => {
  it('returns tokenVersion without restrictions', async () => {
    const { service, redis } = makeService({})
    const state = await service.getState(7)
    expect(state).toMatchObject({ exists: true, tokenVersion: 3, banned: false })
    expect(redis.set).toHaveBeenCalledWith(
      'user_state:7',
      expect.any(String),
      'EX',
      30,
    )
  })

  it('uses the cached state without touching the database', async () => {
    const { service } = makeService({
      cached: JSON.stringify({
        exists: true,
        tokenVersion: 5,
        banned: true,
        loginBlocked: true,
        bannedUntil: null,
      }),
    })
    await expect(service.getState(7)).resolves.toMatchObject({
      tokenVersion: 5,
      banned: true,
    })
  })

  it('marks permanent bans and login blocks', async () => {
    const { service } = makeService({
      restrictions: [{ type: 'ban', endsAt: null }],
    })
    const state = await service.getState(7)
    expect(state).toMatchObject({ banned: true, loginBlocked: true, bannedUntil: null })
  })

  it('records the latest end time for temporary restrictions', async () => {
    const { service } = makeService({
      restrictions: [
        { type: 'login_block', endsAt: new Date('2026-11-02T00:00:00Z') },
        { type: 'mute', endsAt: new Date('2026-11-05T00:00:00Z') },
      ],
    })
    const state = await service.getState(7)
    expect(state).toMatchObject({
      banned: false,
      loginBlocked: true,
      bannedUntil: '2026-11-02T00:00:00.000Z',
    })
  })

  it('rejects login for banned users', async () => {
    const { service } = makeService({
      restrictions: [{ type: 'ban', endsAt: null }],
    })
    await expect(service.assertCanLogin(7)).rejects.toBeInstanceOf(ForbiddenException)
    await expect(service.assertCanLogin(7)).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'USER_BANNED' }),
    })
  })

  it('treats a missing user as non-existent and blocked', async () => {
    const { service } = makeService({ user: null })
    await expect(service.getState(7)).resolves.toMatchObject({ exists: false })
    await expect(service.assertCanLogin(7)).rejects.toBeInstanceOf(ForbiddenException)
  })

  it('invalidates the cached state', async () => {
    const { service, redis } = makeService({})
    await service.invalidate(7)
    expect(redis.del).toHaveBeenCalledWith('user_state:7')
  })
})
