/**
 * 开局失败统一文案（纯逻辑，便于单测）。
 *
 * readJson 会把服务端内部错误码（如 STAMINA_EXHAUSTED）过滤成 fallback，
 * 但会保留 error.code；这里优先按 code 还原成用户能理解的原因。
 */
export interface StartErrorInfo {
  message: string
  retryable: boolean
}

interface ErrorLike {
  message?: unknown
  code?: unknown
  status?: unknown
}

const STAMINA_MESSAGE = '体力不足，每小时恢复 1 点，稍后再来'
const LOCKED_MESSAGE = '关卡尚未解锁，先完成上一关'
const NO_GRID_MESSAGE = '暂无可用网格，请稍后重试'
const NETWORK_MESSAGE = '网络异常，请检查网络后重试'
const RATE_LIMIT_MESSAGE = '操作太频繁，请稍后再试'
const AUTH_MESSAGE = '登录已失效，请重新登录'
const DEFAULT_MESSAGE = '对局加载失败，请重试'

function isTechnical(message: string): boolean {
  return /internal|exception|error/i.test(message)
}

function isNetworkLike(message: string): boolean {
  return /fetch|network|socket|timeout|ECONN|ENOTFOUND|EAI_AGAIN/i.test(message)
}

function isSafeUserMessage(message: string): boolean {
  if (!message) return false
  // 只展示中文业务文案；英文/代码/技术文案一律走 fallback
  return /[\u4e00-\u9fa5]/.test(message) && !isTechnical(message)
}

export function describeStartError(
  error: unknown,
  fallback: string = DEFAULT_MESSAGE,
): StartErrorInfo {
  const e: ErrorLike =
    error !== null && typeof error === 'object' ? (error as ErrorLike) : {}
  const code = typeof e.code === 'string' ? e.code : ''
  const raw = typeof e.message === 'string' ? e.message : ''
  const status = typeof e.status === 'number' ? e.status : undefined

  if (code === 'STAMINA_EXHAUSTED') {
    return { message: STAMINA_MESSAGE, retryable: false }
  }
  if (raw === '关卡尚未解锁' || code === 'LEVEL_LOCKED') {
    return { message: LOCKED_MESSAGE, retryable: false }
  }
  if (raw === '暂无可用网格，请稍后重试' || code === 'NO_GRID') {
    return { message: NO_GRID_MESSAGE, retryable: true }
  }
  if (status === 401) {
    return { message: AUTH_MESSAGE, retryable: false }
  }
  if (status === 429) {
    return { message: RATE_LIMIT_MESSAGE, retryable: true }
  }
  if (status === undefined) {
    // 无 HTTP 状态通常是 fetch/网络层失败；其它未知异常交给调用方文案。
    return isNetworkLike(raw)
      ? { message: NETWORK_MESSAGE, retryable: true }
      : { message: fallback, retryable: true }
  }
  if (status >= 500) {
    // 5xx 不把服务端技术文案透传给玩家，保留调用方的可重试提示。
    return { message: fallback, retryable: true }
  }
  if (isSafeUserMessage(raw)) {
    return { message: raw, retryable: true }
  }
  return { message: fallback, retryable: true }
}

export { DEFAULT_MESSAGE as DEFAULT_START_ERROR_MESSAGE }
