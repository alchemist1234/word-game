import { cstDateStr } from '../../common/time'
import { adminErrors } from './admin-exception'

/** CST=UTC+8 固定偏移，用于把 CST 自然日边界换算成 UTC 时间 */
const CST_OFFSET_MS = 8 * 3600 * 1000

function parseDateOnly(value: string): { year: number; month: number; day: number } | null {
  const matched = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim())
  if (!matched) return null
  const year = Number(matched[1])
  const month = Number(matched[2])
  const day = Number(matched[3])
  const probe = new Date(Date.UTC(year, month - 1, day))
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null
  }
  return { year, month, day }
}

/** CST 某日 00:00 对应的 UTC 时刻 */
export function cstDayStartUtc(dateStr: string): Date {
  const parsed = parseDateOnly(dateStr)
  if (!parsed) throw adminErrors.invalidInput(`日期不合法：${dateStr}`)
  return new Date(
    Date.UTC(parsed.year, parsed.month - 1, parsed.day) - CST_OFFSET_MS,
  )
}

/** CST 日期闭区间 -> UTC [from, toExclusive) */
export function cstDateRange(
  dateFrom?: string | null,
  dateTo?: string | null,
): { from: Date | null; toExclusive: Date | null } {
  const from = dateFrom ? cstDayStartUtc(dateFrom) : null
  let toExclusive: Date | null = null
  if (dateTo) {
    const start = cstDayStartUtc(dateTo)
    toExclusive = new Date(start.getTime() + 24 * 3600 * 1000)
  }
  return { from, toExclusive }
}

/** 今天（CST）往前 N 天的日期字符串，含今天自身偏移 */
export function cstDateDaysAgo(daysAgo: number, now = new Date()): string {
  return cstDateStr(new Date(now.getTime() - daysAgo * 24 * 3600 * 1000))
}

/** 今日 CST 的 YYYY-MM-DD */
export function cstToday(now = new Date()): string {
  return cstDateStr(now)
}
