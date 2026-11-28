import type { DataSource, EntityManager } from 'typeorm'
import { AdminPlayerService } from './admin-player.service'
import { UserRestrictionEntity } from '../../user/user-restriction.entity'
import { AdminUserNoteEntity } from './admin-user-note.entity'
import type { UserStateService } from '../../user/user-state.service'
import type { AdminAuditService } from '../audit/admin-audit.service'
import type { AdminPrincipal } from '../common/admin-principal'

const PRINCIPAL: AdminPrincipal = {
  id: 1,
  username: 'admin',
  displayName: '管理员',
  role: 'super_admin',
  roleCodes: ['super_admin'],
  permissions: ['user.read', 'user.ban', 'user.nickname', 'user.force_logout', 'user.note'],
  mfaEnabled: true,
}
const META = { ip: '10.0.0.1', userAgent: 'jest' }
const NOW = new Date('2026-11-01T00:00:00Z')

const PLAYER_ROW = {
  id: '7',
  nickname: '玩家7',
  phone: '13812345678',
  level: 3,
  exp: 120,
  rankTier: 2,
  rankScore: 150,
  coins: 300,
  diamonds: 5,
  stamina: 4,
  chapterCurrent: 2,
  createdAt: NOW,
  restricted: true,
}

function makeService(options: {
  restriction?: UserRestrictionEntity | null
}): {
  service: AdminPlayerService
  manager: { query: jest.Mock; getRepository: jest.Mock }
  audit: { log: jest.Mock }
  userState: { invalidate: jest.Mock }
  restrictionRepo: { create: jest.Mock; save: jest.Mock; createQueryBuilder: jest.Mock }
  noteRepo: { create: jest.Mock; save: jest.Mock }
} {
  const restrictionRepo = {
    create: jest.fn((value: Partial<UserRestrictionEntity>) => value as UserRestrictionEntity),
    save: jest.fn(async (value: UserRestrictionEntity) => ({ ...value, id: 11 })),
    createQueryBuilder: jest.fn(() => {
      const builder: { setLock: jest.Mock; where: jest.Mock; getOne: jest.Mock } = {
        setLock: jest.fn(),
        where: jest.fn(),
        getOne: jest.fn(async () => options.restriction ?? null),
      }
      builder.setLock.mockReturnValue(builder)
      builder.where.mockReturnValue(builder)
      return builder
    }),
  }
  const noteRepo = {
    create: jest.fn((value: Partial<AdminUserNoteEntity>) => value as AdminUserNoteEntity),
    save: jest.fn(async (value: AdminUserNoteEntity) => ({ ...value, id: 21 })),
  }
  const manager = {
    query: jest.fn(async (sql: string) => {
      if (sql.includes('SELECT id FROM users')) return [{ id: '7' }]
      if (sql.includes('SELECT nickname FROM users')) return [{ nickname: '旧昵称' }]
      return undefined
    }),
    getRepository: jest.fn((entity: unknown) =>
      entity === (UserRestrictionEntity as unknown) ? restrictionRepo : noteRepo,
    ),
  }
  const dataSource = {
    transaction: jest.fn(
      async (callback: (value: EntityManager) => Promise<unknown>) =>
        callback(manager as unknown as EntityManager),
    ),
    query: jest.fn(async (sql: string) => {
      if (sql.includes('COUNT(*)::int AS total FROM users')) return [{ total: '1' }]
      // 用户主查询包含 EXISTS 子查询（也含 user_restrictions），需优先匹配
      if (sql.includes('SELECT u.id, u.nickname')) return [{ ...PLAYER_ROW }]
      if (sql.includes('FROM user_auths')) return [{ platform: 'h5' }]
      if (sql.includes('FROM user_found_words')) return [{ total: '12' }]
      if (sql.includes('FROM user_progress')) return [{ total: '3' }]
      if (sql.includes('FROM match_players')) {
        return [
          { id: 'm1', mode: 'casual', status: 'ended', score: 88, rank: 1, maxCombo: 4, startedAt: NOW, endedAt: NOW },
        ]
      }
      if (sql.includes('FROM daily_attempts')) {
        return [{ date: '2026-11-01', score: 40, maxCombo: 2, foundCount: 5 }]
      }
      if (sql.includes('FROM user_restrictions r')) {
        return [
          {
            id: '11',
            type: 'ban',
            reason: '违规',
            status: 'active',
            startsAt: NOW,
            endsAt: null,
            createdAt: NOW,
            createdByName: 'admin',
            revokedAt: null,
            revokedByName: null,
          },
        ]
      }
      if (sql.includes('FROM admin_user_notes n')) {
        return [{ id: '21', content: '观察中', createdAt: NOW, adminName: 'admin' }]
      }
      if (sql.includes('WHERE u.id = $1')) return [{ ...PLAYER_ROW }]
      if (sql.includes('FROM users u')) return [{ ...PLAYER_ROW }]
      return []
    }),
  }
  const audit = { log: jest.fn(async () => undefined) }
  const userState = { invalidate: jest.fn(async () => undefined) }
  const service = new AdminPlayerService(
    dataSource as unknown as DataSource,
    userState as unknown as UserStateService,
    audit as unknown as AdminAuditService,
  )
  return { service, manager, audit, userState, restrictionRepo, noteRepo }
}

describe('AdminPlayerService', () => {
  it('lists players with masked phone and restricted flag', async () => {
    const { service } = makeService({})
    const result = await service.list({ page: 1, pageSize: 20 })
    expect(result.total).toBe(1)
    expect(result.list[0]).toMatchObject({
      id: 7,
      phoneMasked: '138****5678',
      restricted: true,
    })
  })

  it('loads a full detail with auths, stats, matches, restrictions and notes', async () => {
    const { service } = makeService({})
    const detail = await service.getDetail(7)
    expect(detail).toMatchObject({
      id: 7,
      phoneMasked: '138****5678',
      authPlatforms: ['h5'],
      collectedWords: 12,
      levelsCleared: 3,
    })
    expect(detail.recentMatches).toHaveLength(1)
    expect(detail.restrictions[0]).toMatchObject({ type: 'ban', createdByName: 'admin' })
    expect(detail.notes[0]).toMatchObject({ content: '观察中' })
  })

  it('creates a ban, bumps tokenVersion and invalidates the state cache', async () => {
    const ctx = makeService({})
    const detail = await ctx.service.createRestriction(
      7,
      { type: 'ban', reason: '外挂' },
      PRINCIPAL,
      META,
    )
    expect(detail.id).toBe(7)
    expect(ctx.manager.query).toHaveBeenCalledWith(
      expect.stringContaining('"tokenVersion" = "tokenVersion" + 1'),
      [7],
    )
    expect(ctx.audit.log).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'user.restrict', targetType: 'user' }),
    )
    expect(ctx.userState.invalidate).toHaveBeenCalledWith(7)
  })

  it('does not bump tokenVersion for a login block', async () => {
    const ctx = makeService({})
    await ctx.service.createRestriction(
      7,
      { type: 'login_block', reason: '异常登录', durationHours: 24 },
      PRINCIPAL,
      META,
    )
    expect(ctx.manager.query).not.toHaveBeenCalledWith(
      expect.stringContaining('"tokenVersion" = "tokenVersion" + 1'),
      expect.anything(),
    )
    expect(ctx.restrictionRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ endsAt: expect.any(Date) }),
    )
  })

  it('revokes an active restriction', async () => {
    const ctx = makeService({
      restriction: {
        id: 11,
        userId: 7,
        type: 'ban',
        status: 'active',
        revokedBy: null,
        revokedAt: null,
      } as UserRestrictionEntity,
    })
    await ctx.service.revokeRestriction(7, 11, '申诉通过', PRINCIPAL, META)
    expect(ctx.restrictionRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'revoked', revokedBy: 1 }),
    )
    expect(ctx.audit.log).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'user.restrict_revoke' }),
    )
  })

  it('renames a player with before/after audit', async () => {
    const ctx = makeService({})
    await ctx.service.rename(7, ' 新昵称 ', PRINCIPAL, META)
    expect(ctx.manager.query).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE users SET nickname'),
      [7, '新昵称'],
    )
    expect(ctx.audit.log).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        action: 'user.nickname',
        before: { nickname: '旧昵称' },
        after: { nickname: '新昵称' },
      }),
    )
  })

  it('forces logout and adds a note', async () => {
    const ctx = makeService({})
    await ctx.service.forceLogout(7, PRINCIPAL, META)
    expect(ctx.audit.log).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'user.force_logout' }),
    )
    await ctx.service.addNote(7, { content: '观察中' }, PRINCIPAL, META)
    expect(ctx.noteRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 7, adminId: 1, content: '观察中' }),
    )
  })
})
