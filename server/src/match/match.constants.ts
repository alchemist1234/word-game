export const DISCONNECT_GRACE_MS = 30000
export const MATCH_DURATION = 180
export const COUNTDOWN_SEC = 3
export const MATCH_TIERS = [1, 2, 3, 4, 5, 6, 7]
export const SESSION_TTL = 600

/** AI 补位的等待区间：休闲模式尽量快，段位赛给真人多留一点时间。 */
const AI_FILL_RANGES: Record<'casual' | 'ranked', Record<'2' | '4', readonly [number, number]>> = {
  casual: { '2': [6000, 9000], '4': [6000, 8000] },
  ranked: { '2': [12000, 15000], '4': [10000, 14000] },
}

/** 4 人局每补 1 人之间的展示/等待步长。 */
export const AI_JOIN_STAGGER_MS = 1200

function aiFillRangeMs(mode: string | undefined, size: number): readonly [number, number] {
  const modeKey = mode === 'ranked' ? 'ranked' : 'casual'
  const sizeKey = size === 4 ? '4' : '2'
  return AI_FILL_RANGES[modeKey][sizeKey]
}

/** 每个队列条目在入队时随机一个“AI 补位时间”，避免所有人整点匹配到 AI。 */
export function aiFillDelayMs(mode: string | undefined, size: number): number {
  const [min, max] = aiFillRangeMs(mode, size)
  return min + Math.floor(Math.random() * (max - min + 1))
}

/** 旧队列条目没有 aiFillAt 时的确定性回退值，避免每次扫描重新随机。 */
export function resolveAiFillAt(
  meta: Record<string, string>,
  mode: string | undefined,
  size: number,
): number {
  const enqueuedAt = Number.parseInt(meta.enqueuedAt || '0', 10)
  if (enqueuedAt <= 0) return Number.MAX_SAFE_INTEGER
  const explicit = Number.parseInt(meta.aiFillAt || '0', 10)
  if (explicit > 0) return explicit
  return enqueuedAt + aiFillRangeMs(mode, size)[1]
}

export const QUEUE_LOCK_TTL_SECONDS = 10
export const QUEUE_ENTRY_TTL_SECONDS = 150
export const QUEUE_STALE_MS = 120000
export const QUEUE_CONNECT_GRACE_MS = 5000
export const WS_OPEN = 1
