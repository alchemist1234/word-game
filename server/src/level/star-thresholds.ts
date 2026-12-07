/**
 * 关卡星级阈值（纯函数）。
 *
 * 口径：
 * - `stars` 是 [1★, 2★, 3★] 的权威阈值；
 * - 1★/2★ 必须可达，否则本局不应开局；
 * - 棋盘容量不足时只下调 3★，且保证 1★ < 2★ < 3★。
 */
export type StarThresholds = [number, number, number]

export interface ResolvedStarThresholds {
  thresholds: StarThresholds
  adjusted: boolean
}

export function isValidThresholds(value: readonly number[]): boolean {
  return (
    value.length === 3 &&
    value.every((n) => Number.isFinite(n) && n > 0) &&
    value[0] < value[1] &&
    value[1] < value[2]
  )
}

/** 棋盘容量能支撑的星级阈值；容量连 2★ 都撑不住时返回 null（调用方应重生成/退款）。 */
export function resolveStarThresholds(
  base: readonly number[],
  capacity: number,
): ResolvedStarThresholds | null {
  if (!isValidThresholds(base) || !Number.isFinite(capacity) || capacity <= 0) {
    return null
  }
  const [s1, s2, s3] = base
  if (capacity >= s3) {
    return { thresholds: [s1, s2, s3], adjusted: false }
  }
  // 容量不足时保留 1★/2★，只把 3★ 压到棋盘真实上限。
  const capped = Math.floor(capacity)
  if (capped <= s2) return null
  return { thresholds: [s1, s2, capped], adjusted: true }
}

/**
 * 连败保护：连续 0★ 后把整组阈值下调（默认 -20%），仍保证严格递增。
 * 对 [1,2,3] 这类小阈值可能不变，这属于预期（整数无法再降）。
 */
export function scaleStarsForMercy(
  base: readonly number[],
  scale = 0.8,
): StarThresholds {
  if (!isValidThresholds(base) || !Number.isFinite(scale) || scale <= 0) {
    return [1, 2, 3]
  }
  const s1 = Math.max(1, Math.round(base[0] * scale))
  const s2 = Math.max(s1 + 1, Math.round(base[1] * scale))
  const s3 = Math.max(s2 + 1, Math.round(base[2] * scale))
  return [s1, s2, s3]
}

/** 按阈值判定星级；阈值非法时按 0 星处理，避免脏配置把玩家送进 3★。 */
export function starsFor(actual: number, thresholds: readonly number[]): number {
  if (!isValidThresholds(thresholds) || !Number.isFinite(actual)) return 0
  if (actual >= thresholds[2]) return 3
  if (actual >= thresholds[1]) return 2
  if (actual >= thresholds[0]) return 1
  return 0
}
