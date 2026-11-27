import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { JwtService } from '@nestjs/jwt'
import Redis from 'ioredis'
import { REDIS_TOKEN } from './redis.module'
import { RATE_LIMIT_KEY, type RateLimitOptions } from './rate-limit.decorator'

const INCR_WITH_TTL_SCRIPT = `
local current = redis.call('INCR', KEYS[1])
if redis.call('PTTL', KEYS[1]) < 0 then
  redis.call('EXPIRE', KEYS[1], tonumber(ARGV[1]))
end
return current
`

interface RateLimitRequest {
  headers?: Record<string, string | undefined>
  ip?: string
  method?: string
  route?: { path?: string }
}

/** 基于 Redis 的轻量限流；Redis 异常时 fail-open，避免影响主流程可用性。 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly logger = new Logger(RateLimitGuard.name)
  private lastWarnAt = 0

  constructor(
    private readonly reflector: Reflector,
    @Inject(REDIS_TOKEN) private readonly redis: Redis,
    private readonly jwtService: JwtService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const options = this.reflector.getAllAndOverride<RateLimitOptions>(
      RATE_LIMIT_KEY,
      [context.getHandler(), context.getClass()],
    )
    if (!options) return true
    if (context.getType<'http' | 'ws'>() !== 'http') return true
    const request = context.switchToHttp().getRequest<RateLimitRequest>()
    const identity = this.resolveIdentity(request)
    const route = `${request.method ?? 'HTTP'}:${
      request.route?.path ?? context.getHandler().name
    }`
    const key = `rate_limit:${route}:${identity}`
    let count: number
    if (this.redis.status !== 'ready') {
      this.warnThrottled('rate limit skipped: redis not ready')
      return true
    }
    try {
      count = Number(
        await this.redis.eval(
          INCR_WITH_TTL_SCRIPT,
          1,
          key,
          options.windowSec.toString(),
        ),
      )
    } catch (error) {
      this.warnThrottled(`rate limit skipped: ${(error as Error).message}`)
      return true
    }
    if (!Number.isFinite(count)) {
      this.warnThrottled('rate limit skipped: invalid counter')
      return true
    }
    if (count > options.limit) {
      throw new HttpException(
        { code: 'RATE_LIMITED', message: '请求过于频繁，请稍后再试' },
        HttpStatus.TOO_MANY_REQUESTS,
      )
    }
    return true
  }

  /** 已验证 token 用 userId；未认证/无效 token 用 IP，避免随机 Authorization 头绕过。 */
  private resolveIdentity(request: RateLimitRequest): string {
    const auth = request.headers?.authorization
    if (auth?.startsWith('Bearer ')) {
      try {
        const payload = this.jwtService.verify<{ userId?: number | string }>(
          auth.slice(7),
        )
        if (payload.userId !== undefined && payload.userId !== null) {
          const userId = Number(payload.userId)
          if (Number.isInteger(userId) && userId > 0) {
            return `user:${userId}`
          }
        }
      } catch {
        // 无效 token 落回 IP 桶
      }
    }
    return `ip:${request.ip ?? 'unknown'}`
  }

  private warnThrottled(message: string): void {
    const now = Date.now()
    if (now - this.lastWarnAt < 10_000) return
    this.lastWarnAt = now
    this.logger.warn(message)
  }
}
