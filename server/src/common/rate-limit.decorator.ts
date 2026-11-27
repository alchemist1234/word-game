import { SetMetadata } from '@nestjs/common'

export const RATE_LIMIT_KEY = 'rate-limit'

export interface RateLimitOptions {
  limit: number
  windowSec: number
}

/** 标记需要限流的 HTTP 路由；未标记的路由不受影响。 */
export const RateLimit = (options: RateLimitOptions): MethodDecorator => {
  if (
    !Number.isFinite(options.limit) ||
    !Number.isFinite(options.windowSec) ||
    options.limit <= 0 ||
    options.windowSec <= 0
  ) {
    throw new Error('RateLimit 配置非法：limit 与 windowSec 必须为正数')
  }
  return SetMetadata(RATE_LIMIT_KEY, options)
}
