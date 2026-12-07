/** 连续无效猜词惩罚参数（与 Redis 脚本共用，避免前后端口径漂移）。 */
export const FREE_INVALID_GUESSES = 2

/** 连续第 N 次无效猜词对应的冷却毫秒数；索引即 streak，超出取最后一项。 */
export const INVALID_COOLDOWN_TABLE = [0, 0, 0, 1500, 3000, 4500, 6000] as const

/** 同一会话两次无效提词的最小间隔，防止脚本高频枚举。 */
export const SUBMIT_THROTTLE_MS = 300

/** 连续第 N 次无效猜词对应的冷却时间；前 2 次为 0。 */
export function invalidCooldownMs(streak: number): number {
  if (!Number.isFinite(streak)) return 0
  const index = Math.min(
    Math.max(Math.floor(streak), 0),
    INVALID_COOLDOWN_TABLE.length - 1,
  )
  return INVALID_COOLDOWN_TABLE[index]
}
