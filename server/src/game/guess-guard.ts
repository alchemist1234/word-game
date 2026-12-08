/** 短时高频猜词的滑动窗口参数（与 Redis 脚本共用，避免口径漂移）。 */
export const INVALID_GUESS_WINDOW_MS = 10_000
export const INVALID_GUESS_LIMIT = 8
export const INVALID_GUESS_PAUSE_MS = 1_000
/** 异常早退路径（word_not_match）的轻量内部节流，不影响正常词。 */
export const EARLY_FAILURE_THROTTLE_MS = 250

/** 窗口内达到阈值时返回停顿毫秒数；不做累计升级。 */
export function invalidPauseMs(count: number): number {
  if (!Number.isFinite(count) || count < INVALID_GUESS_LIMIT) return 0
  return INVALID_GUESS_PAUSE_MS
}

/** 统一生成会话的无效提词窗口/序列键，避免多处字符串漂移。 */
export function invalidWindowKeys(sessionKey: string): {
  window: string
  sequence: string
} {
  const window = `${sessionKey}:invalid-window`
  return { window, sequence: `${window}:seq` }
}
