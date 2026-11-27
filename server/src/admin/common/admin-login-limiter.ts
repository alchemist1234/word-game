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
 * 管理端登录限流/锁定（技术设计 §5.4）。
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

  async isLocked(username: string): Promise<boolean> {
    try {
      const exists = await this.redis.exists(this.lockKey(username))
      return exists === 1
    } catch (error) {
      this.warn(`admin lock check skipped: ${(error as Error).message}`)
      return false
    }
  }

  /** 记录一次密码错误；达到阈值则锁定 */
  async recordFailure(username: string): Promise<boolean> {
    const failures = await this.incr(
      this.failKey(username),
      config.admin.login.lockSec,
    )
    if (failures === null) return false
    if (failures < config.admin.login.maxFailures) return false
    try {
      await this.redis.set(this.lockKey(username), '1', 'EX', config.admin.login.lockSec)
    } catch (error) {
      this.warn(`admin lock write skipped: ${(error as Error).message}`)
    }
    return true
  }

  async clear(username: string): Promise<void> {
    try {
      await this.redis.del(this.failKey(username), this.lockKey(username))
    } catch (error) {
      this.warn(`admin failure reset skipped: ${(error as Error).message}`)
    }
  }

  private async incr(key: string, ttlSec: number): Promise<number | null> {
    if (this.redis.status !== 'ready') {
      this.warn('admin login limiter skipped: redis not ready')
      return null
    }
    try {
      const value = Number(
        await this.redis.eval(INCR_WITH_TTL_SCRIPT, 1, key, ttlSec.toString()),
      )
      return Number.isFinite(value) ? value : null
    } catch (error) {
      this.warn(`admin login limiter skipped: ${(error as Error).message}`)
      return null
    }
  }

  private failKey(username: string): string {
    return `admin_login_fail:user:${username}`
  }

  private lockKey(username: string): string {
    return `admin_lock:user:${username}`
  }

  private warn(message: string): void {
    const now = Date.now()
    if (now - this.lastWarnAt < 10_000) return
    this.lastWarnAt = now
    this.logger.warn(message)
  }
}
