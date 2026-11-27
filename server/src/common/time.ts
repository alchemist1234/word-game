/** CST 时间工具（Asia/Shanghai，迭代7 §4.3） */

export function cstDateStr(d = new Date()): string {
  // en-CA = YYYY-MM-DD，指定时区 Asia/Shanghai
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d)
}

export function cstMonthStr(d = new Date()): string {
  // YYYYMM
  const s = cstDateStr(d) // YYYY-MM-DD
  return s.slice(0, 4) + s.slice(5, 7)
}

export function cstDateToDayKey(dateStr: string): string {
  // YYYY-MM-DD -> YYYYMMDD
  return dateStr.replace(/-/g, '')
}

/** CST 固定 UTC+8，用于把月份边界换算成 UTC 时间戳。 */
export const CST_OFFSET_MS = 8 * 3600 * 1000

/** 返回 CST 某月 [start, end) 的 UTC Date 区间。 */
export function cstMonthRange(monthStr: string): { start: Date; end: Date } {
  const matched = /^(\d{4})(\d{2})$/.exec(monthStr)
  const year = Number(matched?.[1])
  const month = Number(matched?.[2])
  if (!matched || month < 1 || month > 12) {
    throw new Error(`cstMonthRange: invalid month string "${monthStr}"`)
  }
  return {
    start: new Date(Date.UTC(year, month - 1, 1) - CST_OFFSET_MS),
    end: new Date(Date.UTC(year, month, 1) - CST_OFFSET_MS),
  }
}
