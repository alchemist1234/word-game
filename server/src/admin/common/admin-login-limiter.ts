import { Logger } from '@nestjs/common'
import type Redis from 'ioredis'
import { config } from '../../common/config'

const INCR_WITH_TTL_SCRIPT = `
local current = redis.call('INCR', KEYS[1])
if redis.call('TTL', KEYS[1]) < 0 then
  redis.call('EXPIRE', KEYS[1], tonumber(ARGV[1]))
end
return current
`

/**
 * 管理端限流/锁定（技术设计 §5.4）。
 * key 由调用方拼装，登录与改密使用各自的命名空间。
 * Redis 异常时 fail-open：管理端可用性优先，密码校验本身仍然生效。
 */
export class AdminLoginLimiter {
  private readonly logger = new Logger(AdminLoginLimiter.name)
  private lastWarnAt = 0

  constructor(private readonly redis: Redis) {}

  /** 窗口内自增计数；返回 true 表示仍在允许范围内 */
  async consumeWindow(key: string, limit: number, windowSec: number): Promise<boolean> {
    const count = await this.incr(key, windowSec)
    if (count === null) return true
    return count <= limit
  }

  /** SET NX：一次性票据/验证码防重放；Redis 异常时放行 */
  async claimOnce(key: string, ttlSec: number): Promise<boolean> {
    if (this.redis.status !== 'ready') {
      this.warn('admin claim skipped: redis not ready')
      return true
    }
    try {
      const result = await this.redis.set(key, '1', 'EX', ttlSec, 'NX')
      return result === 'OK'
    } catch (error) {
      this.warn(`admin claim skipped: ${(error as Error).message}`)
      return true
    }
  }

  async isLocked(lockKey: string): Promise<boolean> {
    try {
      const exists = await this.redis.exists(lockKey)
      return exists === 1
    } catch (error) {
      this.warn(`admin lock check skipped: ${(error as Error).message}`)
      return false
    }
  }

  /** 记录一次密码错误；达到阈值则按 lockKey 锁定 */
  async recordFailure(failureKey: string, lockKey: string): Promise<boolean> {
    const failures = await this.incr(failureKey, config.admin.login.lockSec)
    if (failures === null) return false
    if (failures < config.admin.login.maxFailures) return false
    try {
      await this.redis.set(lockKey, '1', 'EX', config.admin.login.lockSec)
    } catch (error) {
      this.warn(`admin lock write skipped: ${(error as Error).message}`)
    }
    return true
  }

  async clear(...keys: string[]): Promise<void> {
    if (keys.length === 0) return
    try {
      await this.redis.del(...keys)
    } catch (error) {
      this.warn(`admin failure reset skipped: ${(error as Error).message}`)
    }
  }

  private async incr(key: string, ttlSec: number): Promise<number | null> {
    if (this.redis.status !== 'ready') {
      this.warn('admin limiter skipped: redis not ready')
      return null
    }
    try {
      const value = Number(
        await this.redis.eval(INCR_WITH_TTL_SCRIPT, 1, key, ttlSec.toString()),
      )
      return Number.isFinite(value) ? value : null
    } catch (error) {
      this.warn(`admin limiter skipped: ${(error as Error).message}`)
      return null
    }
  }

  private warn(message: string): void {
    const now = Date.now()
    if (now - this.lastWarnAt < 10_000) return
    this.lastWarnAt = now
    this.logger.warn(message)
  }
}
