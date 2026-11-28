import { Inject, Injectable, Logger, ForbiddenException } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Repository } from 'typeorm'
import Redis from 'ioredis'
import { UserEntity } from './user.entity'
import { UserRestrictionEntity } from './user-restriction.entity'
import { REDIS_TOKEN } from '../common/redis.module'

export interface UserState {
  exists: boolean
  tokenVersion: number
  banned: boolean
  loginBlocked: boolean
  /** ISO 时间；null = 永久 */
  bannedUntil: string | null
}

const STATE_TTL_SEC = 30
const DEFAULT_STATE: UserState = {
  exists: false,
  tokenVersion: 0,
  banned: true,
  loginBlocked: true,
  bannedUntil: null,
}

/**
 * 玩家封禁/登录限制状态（Redis 30s 缓存）。
 * 封禁变更通过 invalidate() 立即生效；多实例最多滞后 30s。
 */
@Injectable()
export class UserStateService {
  private readonly logger = new Logger(UserStateService.name)
  private lastWarnAt = 0

  constructor(
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    @InjectRepository(UserRestrictionEntity)
    private readonly restrictionRepo: Repository<UserRestrictionEntity>,
    @Inject(REDIS_TOKEN) private readonly redis: Redis,
  ) {}

  async getState(userId: number): Promise<UserState> {
    const key = this.cacheKey(userId)
    try {
      const cached = await this.redis.get(key)
      if (cached) return JSON.parse(cached) as UserState
    } catch (error) {
      this.warn(`user state cache read failed: ${(error as Error).message}`)
    }

    let state: UserState
    try {
      state = await this.loadState(userId)
    } catch (error) {
      // 可用性优先：状态查询异常时不阻断对局；封禁由登录与后续请求再次校验
      this.warn(`user state load failed: ${(error as Error).message}`)
      return { ...DEFAULT_STATE, exists: true, banned: false, loginBlocked: false }
    }
    try {
      await this.redis.set(key, JSON.stringify(state), 'EX', STATE_TTL_SEC)
    } catch (error) {
      this.warn(`user state cache write failed: ${(error as Error).message}`)
    }
    return state
  }

  /** 登录前实时校验（不走缓存），返回后仍由调用方签发带 ver 的 token */
  async assertCanLogin(userId: number): Promise<void> {
    const state = await this.loadState(userId)
    if (!state.loginBlocked) return
    throw new ForbiddenException({
      code: 'USER_BANNED',
      message: state.bannedUntil
        ? `账号已被限制，解除时间 ${new Date(state.bannedUntil).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}`
        : '账号已被封禁，请联系客服',
      bannedUntil: state.bannedUntil,
    })
  }

  async invalidate(userId: number): Promise<void> {
    try {
      await this.redis.del(this.cacheKey(userId))
    } catch (error) {
      this.warn(`user state cache invalidate failed: ${(error as Error).message}`)
    }
  }

  private async loadState(userId: number): Promise<UserState> {
    const user = await this.userRepo.findOne({
      where: { id: userId },
      select: { id: true, tokenVersion: true },
    })
    if (!user) return DEFAULT_STATE

    const rows = await this.restrictionRepo
      .createQueryBuilder('r')
      .select('r.type', 'type')
      .addSelect('MAX(r.endsAt)', 'endsAt')
      .where('r.userId = :userId', { userId })
      .andWhere('r.status = :status', { status: 'active' })
      .andWhere('(r.endsAt IS NULL OR r.endsAt > now())')
      .groupBy('r.type')
      .getRawMany<{ type: string; endsAt: Date | string | null }>()

    const active = new Map(rows.map((row) => [row.type, row.endsAt]))
    const loginTypes = ['ban', 'login_block'] as const
    const blocking = loginTypes.filter((type) => active.has(type))
    let bannedUntil: string | null = null
    for (const type of blocking) {
      const endsAt = active.get(type)
      if (endsAt === null || endsAt === undefined) {
        bannedUntil = null
        break
      }
      const iso = new Date(endsAt).toISOString()
      if (bannedUntil === null || iso > bannedUntil) bannedUntil = iso
    }

    return {
      exists: true,
      tokenVersion: user.tokenVersion ?? 0,
      banned: active.has('ban'),
      loginBlocked: blocking.length > 0,
      bannedUntil,
    }
  }

  private cacheKey(userId: number): string {
    return `user_state:${userId}`
  }

  private warn(message: string): void {
    const now = Date.now()
    if (now - this.lastWarnAt < 10_000) return
    this.lastWarnAt = now
    this.logger.warn(message)
  }
}
