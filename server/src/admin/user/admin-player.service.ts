import { Injectable } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource, EntityManager } from 'typeorm'
import { UserRestrictionEntity } from '../../user/user-restriction.entity'
import { AdminUserNoteEntity } from './admin-user-note.entity'
import { UserStateService } from '../../user/user-state.service'
import { AdminAuditService } from '../audit/admin-audit.service'
import { adminErrors } from '../common/admin-exception'
import {
  escapeLike,
  normalizeQueryText,
  toPageResult,
  type AdminPageResult,
} from '../common/pagination.dto'
import type { AdminPrincipal } from '../common/admin-principal'
import type { AdminRequestAuditMeta } from '../common/request-meta'
import type {
  AdminPlayerQueryDto,
  CreateUserNoteDto,
  CreateUserRestrictionDto,
} from './dto/admin-player.dto'

export interface AdminPlayerItem {
  id: number
  nickname: string | null
  phoneMasked: string | null
  level: number
  rankTier: number
  rankScore: number
  coins: number
  diamonds: number
  stamina: number
  restricted: boolean
  createdAt: Date
}

export interface AdminPlayerRestriction {
  id: number
  type: string
  reason: string
  status: string
  startsAt: Date
  endsAt: Date | null
  createdAt: Date
  createdByName: string | null
  revokedAt: Date | null
  revokedByName: string | null
}

export interface AdminPlayerNote {
  id: number
  content: string
  createdAt: Date
  adminName: string | null
}

export interface AdminPlayerDetail extends AdminPlayerItem {
  chapterCurrent: number
  exp: number
  authPlatforms: string[]
  collectedWords: number
  levelsCleared: number
  recentMatches: Array<{
    id: string
    mode: string
    status: string
    score: number
    rank: number
    maxCombo: number
    startedAt: Date
    endedAt: Date | null
  }>
  recentDaily: Array<{
    date: string
    score: number
    maxCombo: number
    foundCount: number
  }>
  restrictions: AdminPlayerRestriction[]
  notes: AdminPlayerNote[]
}

interface PlayerRow {
  id: string
  nickname: string | null
  phone: string | null
  level: number
  exp: number
  rankTier: number
  rankScore: number
  coins: number
  diamonds: number
  stamina: number
  chapterCurrent: number
  createdAt: Date
  restricted: boolean
}

interface CountRow {
  total: string | number
}

function maskPhone(phone: string | null | undefined): string | null {
  if (!phone) return null
  const digits = phone.replace(/\s/g, '')
  if (digits.length < 7) return '***'
  return `${digits.slice(0, 3)}****${digits.slice(-4)}`
}

function toNumber(value: unknown): number {
  if (value === null || value === undefined) return 0
  const parsed = typeof value === 'number' ? value : Number.parseInt(String(value), 10)
  return Number.isFinite(parsed) ? parsed : 0
}

const RESTRICTED_EXISTS = `EXISTS (
  SELECT 1 FROM user_restrictions r
  WHERE r.user_id = u.id AND r.status = 'active'
    AND r.type IN ('ban', 'login_block')
    AND (r.ends_at IS NULL OR r.ends_at > now())
)`

/** 玩家用户运营：查询/详情/封禁/改名/强制下线/备注（技术设计 §14.5） */
@Injectable()
export class AdminPlayerService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly userState: UserStateService,
    private readonly auditService: AdminAuditService,
  ) {}

  async list(query: AdminPlayerQueryDto): Promise<AdminPageResult<AdminPlayerItem>> {
    const page = query.page ?? 1
    const pageSize = query.pageSize ?? 20
    const params: unknown[] = []
    const conditions: string[] = []

    const q = normalizeQueryText(query.q)
    if (q) {
      params.push(q)
      const exactIndex = params.length
      params.push(`%${escapeLike(q)}%`)
      const likeIndex = params.length
      conditions.push(
        `(u.id::text = $${exactIndex} OR u.phone = $${exactIndex} OR u.nickname ILIKE $${likeIndex} ESCAPE '!')`,
      )
    }
    if (query.status === 'banned') conditions.push(RESTRICTED_EXISTS)
    if (query.status === 'active') conditions.push(`NOT ${RESTRICTED_EXISTS}`)
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''

    const rows = await this.dataSource.query<PlayerRow[]>(
      `SELECT u.id, u.nickname, u.phone, u.level, u."rankTier" AS "rankTier",
              u."rankScore" AS "rankScore", u.coins, u.diamonds, u.stamina,
              u."chapterCurrent" AS "chapterCurrent", u."createdAt" AS "createdAt",
              ${RESTRICTED_EXISTS} AS restricted
       FROM users u
       ${where}
       ORDER BY u.id DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, pageSize, (page - 1) * pageSize],
    )
    const totalRows = await this.dataSource.query<CountRow[]>(
      `SELECT COUNT(*)::int AS total FROM users u ${where}`,
      params,
    )
    return toPageResult(
      rows.map((row) => ({
        id: Number(row.id),
        nickname: row.nickname,
        phoneMasked: maskPhone(row.phone),
        level: row.level,
        rankTier: row.rankTier,
        rankScore: row.rankScore,
        coins: row.coins,
        diamonds: row.diamonds,
        stamina: row.stamina,
        restricted: row.restricted === true,
        createdAt: row.createdAt,
      })),
      toNumber(totalRows[0]?.total),
      page,
      pageSize,
    )
  }

  async getDetail(id: number): Promise<AdminPlayerDetail> {
    const users = await this.dataSource.query<PlayerRow[]>(
      `SELECT u.id, u.nickname, u.phone, u.level, u.exp, u."rankTier" AS "rankTier",
              u."rankScore" AS "rankScore", u.coins, u.diamonds, u.stamina,
              u."chapterCurrent" AS "chapterCurrent", u."createdAt" AS "createdAt",
              ${RESTRICTED_EXISTS} AS restricted
       FROM users u WHERE u.id = $1`,
      [id],
    )
    const user = users[0]
    if (!user) throw adminErrors.playerNotFound()

    const [auths, collected, cleared, matches, daily, restrictions, notes] =
      await Promise.all([
        this.dataSource.query<Array<{ platform: string }>>(
          `SELECT platform FROM user_auths WHERE user_id = $1 ORDER BY id`,
          [id],
        ),
        this.dataSource.query<CountRow[]>(
          `SELECT COUNT(*)::int AS total FROM user_found_words WHERE user_id = $1`,
          [id],
        ),
        this.dataSource.query<CountRow[]>(
          `SELECT COUNT(*)::int AS total FROM user_progress WHERE user_id = $1 AND stars >= 1`,
          [id],
        ),
        this.dataSource.query<
          Array<{
            id: string
            mode: string
            status: string
            score: number
            rank: number
            maxCombo: number
            startedAt: Date
            endedAt: Date | null
          }>
        >(
          `SELECT m.id, m.mode, m.status, mp.score, mp.rank,
                  mp."maxCombo" AS "maxCombo",
                  m."startedAt" AS "startedAt", m."endedAt" AS "endedAt"
           FROM match_players mp
           JOIN matches m ON m.id = mp."matchId"
           WHERE mp."userId" = $1
           ORDER BY m."startedAt" DESC
           LIMIT 5`,
          [id],
        ),
        this.dataSource.query<
          Array<{
            date: string
            score: number
            maxCombo: number
            foundCount: number
          }>
        >(
          `SELECT date, score, "maxCombo", "foundCount"
           FROM daily_attempts WHERE "userId" = $1
           ORDER BY date DESC, id DESC LIMIT 5`,
          [id],
        ),
        this.dataSource.query<AdminPlayerRestriction[]>(
          `SELECT r.id, r.type, r.reason, r.status,
                  r.starts_at AS "startsAt", r.ends_at AS "endsAt",
                  r.created_at AS "createdAt", c.username AS "createdByName",
                  r.revoked_at AS "revokedAt", rv.username AS "revokedByName"
           FROM user_restrictions r
           LEFT JOIN admin_users c ON c.id = r.created_by
           LEFT JOIN admin_users rv ON rv.id = r.revoked_by
           WHERE r.user_id = $1
           ORDER BY r.created_at DESC
           LIMIT 20`,
          [id],
        ),
        this.dataSource.query<AdminPlayerNote[]>(
          `SELECT n.id, n.content, n.created_at AS "createdAt", a.username AS "adminName"
           FROM admin_user_notes n
           LEFT JOIN admin_users a ON a.id = n.admin_id
           WHERE n.user_id = $1
           ORDER BY n.created_at DESC
           LIMIT 20`,
          [id],
        ),
      ])

    return {
      id: Number(user.id),
      nickname: user.nickname,
      phoneMasked: maskPhone(user.phone),
      level: user.level,
      rankTier: user.rankTier,
      rankScore: user.rankScore,
      coins: user.coins,
      diamonds: user.diamonds,
      stamina: user.stamina,
      restricted: user.restricted === true,
      createdAt: user.createdAt,
      chapterCurrent: user.chapterCurrent,
      exp: user.exp,
      authPlatforms: auths.map((auth) => auth.platform),
      collectedWords: toNumber(collected[0]?.total),
      levelsCleared: toNumber(cleared[0]?.total),
      recentMatches: matches.map((match) => ({
        id: match.id,
        mode: match.mode,
        status: match.status,
        score: match.score,
        rank: match.rank,
        maxCombo: match.maxCombo,
        startedAt: match.startedAt,
        endedAt: match.endedAt,
      })),
      recentDaily: daily,
      restrictions: restrictions.map((restriction) => ({
        ...restriction,
        id: Number(restriction.id),
      })),
      notes: notes.map((note) => ({ ...note, id: Number(note.id) })),
    }
  }

  async createRestriction(
    userId: number,
    dto: CreateUserRestrictionDto,
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<AdminPlayerDetail> {
    const endsAt = dto.durationHours
      ? new Date(Date.now() + dto.durationHours * 3600 * 1000)
      : null
    await this.dataSource.transaction(async (manager) => {
      await this.requireUser(manager, userId)
      const repo = manager.getRepository(UserRestrictionEntity)
      const restriction = await repo.save(
        repo.create({
          userId,
          type: dto.type,
          reason: dto.reason.trim(),
          status: 'active',
          startsAt: new Date(),
          endsAt,
          createdBy: principal.id,
        }),
      )
      let tokenVersionBumped = false
      if (dto.type === 'ban') {
        // 封禁立即踢掉已有会话
        await manager.query(
          `UPDATE users SET "tokenVersion" = "tokenVersion" + 1 WHERE id = $1`,
          [userId],
        )
        tokenVersionBumped = true
      }
      await this.auditService.log(manager, {
        adminId: principal.id,
        actorName: principal.username,
        action: 'user.restrict',
        targetType: 'user',
        targetId: String(userId),
        after: {
          type: dto.type,
          reason: restriction.reason,
          endsAt: endsAt ? endsAt.toISOString() : null,
          tokenVersionBumped,
        },
        note: restriction.reason,
        ip: meta.ip,
        userAgent: meta.userAgent,
      })
    })
    await this.userState.invalidate(userId)
    return this.getDetail(userId)
  }

  async revokeRestriction(
    userId: number,
    restrictionId: number,
    reason: string | undefined,
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<AdminPlayerDetail> {
    await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(UserRestrictionEntity)
      const restriction = await repo
        .createQueryBuilder('r')
        .setLock('pessimistic_write')
        .where('r.id = :id', { id: restrictionId })
        .getOne()
      if (!restriction || Number(restriction.userId) !== userId) {
        throw adminErrors.restrictionNotFound()
      }
      if (restriction.status !== 'active') {
        throw adminErrors.restrictionNotActive()
      }
      restriction.status = 'revoked'
      restriction.revokedBy = principal.id
      restriction.revokedAt = new Date()
      await repo.save(restriction)
      await this.auditService.log(manager, {
        adminId: principal.id,
        actorName: principal.username,
        action: 'user.restrict_revoke',
        targetType: 'user',
        targetId: String(userId),
        before: { status: 'active', type: restriction.type },
        after: { status: 'revoked' },
        note: reason?.trim() || null,
        ip: meta.ip,
        userAgent: meta.userAgent,
      })
    })
    await this.userState.invalidate(userId)
    return this.getDetail(userId)
  }

  async rename(
    userId: number,
    nickname: string,
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<AdminPlayerDetail> {
    const next = nickname.trim()
    if (next.length === 0) throw adminErrors.invalidInput('昵称不能为空')
    await this.dataSource.transaction(async (manager) => {
      const rows = await manager.query<Array<{ nickname: string | null }>>(
        `SELECT nickname FROM users WHERE id = $1 FOR UPDATE`,
        [userId],
      )
      if (rows.length === 0) throw adminErrors.playerNotFound()
      const before = rows[0].nickname
      await manager.query(`UPDATE users SET nickname = $2 WHERE id = $1`, [userId, next])
      await this.auditService.log(manager, {
        adminId: principal.id,
        actorName: principal.username,
        action: 'user.nickname',
        targetType: 'user',
        targetId: String(userId),
        before: { nickname: before },
        after: { nickname: next },
        ip: meta.ip,
        userAgent: meta.userAgent,
      })
    })
    return this.getDetail(userId)
  }

  async forceLogout(
    userId: number,
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<AdminPlayerDetail> {
    await this.dataSource.transaction(async (manager) => {
      await this.requireUser(manager, userId)
      await manager.query(
        `UPDATE users SET "tokenVersion" = "tokenVersion" + 1 WHERE id = $1`,
        [userId],
      )
      await this.auditService.log(manager, {
        adminId: principal.id,
        actorName: principal.username,
        action: 'user.force_logout',
        targetType: 'user',
        targetId: String(userId),
        after: { tokenVersionBumped: true },
        ip: meta.ip,
        userAgent: meta.userAgent,
      })
    })
    await this.userState.invalidate(userId)
    return this.getDetail(userId)
  }

  async addNote(
    userId: number,
    dto: CreateUserNoteDto,
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<AdminPlayerDetail> {
    const content = dto.content.trim()
    if (content.length === 0) throw adminErrors.invalidInput('备注不能为空')
    await this.dataSource.transaction(async (manager) => {
      await this.requireUser(manager, userId)
      const repo = manager.getRepository(AdminUserNoteEntity)
      const note = await repo.save(
        repo.create({ userId, adminId: principal.id, content }),
      )
      await this.auditService.log(manager, {
        adminId: principal.id,
        actorName: principal.username,
        action: 'user.note',
        targetType: 'user',
        targetId: String(userId),
        after: { noteId: Number(note.id) },
        ip: meta.ip,
        userAgent: meta.userAgent,
      })
    })
    return this.getDetail(userId)
  }

  private async requireUser(manager: EntityManager, userId: number): Promise<void> {
    const rows = await manager.query<Array<{ id: string }>>(
      `SELECT id FROM users WHERE id = $1`,
      [userId],
    )
    if (rows.length === 0) throw adminErrors.playerNotFound()
  }
}
