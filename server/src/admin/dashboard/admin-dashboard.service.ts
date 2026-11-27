import { Injectable } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource } from 'typeorm'
import { cstDayStartUtc, cstDateDaysAgo, cstToday } from '../common/admin-time'
import type { AdminDashboardTrendQueryDto } from './dto/admin-dashboard.dto'

const DAY_MS = 24 * 3600 * 1000

export interface DashboardSummary {
  usersTotal: number
  usersToday: number
  users7d: number
  collectedWords: number
  dictionaryTotal: number
  wordApplyPending: number
  wordApplyAutoMerged: number
  matchesToday: number
  dailyAttemptsToday: number
}

export interface DashboardTrendItem {
  date: string
  newUsers: number
  wordApplies: number
  matches: number
  foundWords: number
  dailyAttempts: number
}

interface CountRow {
  count: string | number
}

interface TrendRow {
  date: string
  newUsers: number
  wordApplies: number
  matches: number
  foundWords: number
  dailyAttempts: number
}

function toNumber(value: string | number | null | undefined): number {
  if (value === null || value === undefined) return 0
  const parsed = typeof value === 'number' ? value : Number.parseInt(value, 10)
  return Number.isFinite(parsed) ? parsed : 0
}

/**
 * 基础看板（技术设计 §10）。
 * 说明：users/word_applies/user_found_words/daily_attempts 的时间列是 timestamp（UTC 写入），
 * 聚合时先按 UTC 解释再转 CST；matches.endedAt 是 timestamptz，直接转 CST。
 */
@Injectable()
export class AdminDashboardService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async summary(): Promise<DashboardSummary> {
    const dayStart = cstDayStartUtc(cstToday())
    const sevenDaysStart = new Date(dayStart.getTime() - 6 * DAY_MS)
    const cstDate = cstToday()

    const [
      usersTotal,
      usersToday,
      users7d,
      collectedWords,
      dictionaryTotal,
      wordApplyPending,
      wordApplyAutoMerged,
      matchesToday,
      dailyAttemptsToday,
    ] = await Promise.all([
      this.count('SELECT COUNT(*)::int AS count FROM users'),
      this.count('SELECT COUNT(*)::int AS count FROM users WHERE "createdAt" >= $1', [
        dayStart,
      ]),
      this.count(
        'SELECT COUNT(*)::int AS count FROM users WHERE "createdAt" >= $1',
        [sevenDaysStart],
      ),
      this.count('SELECT COUNT(*)::int AS count FROM user_found_words'),
      this.count('SELECT COUNT(*)::int AS count FROM dictionary'),
      this.count(
        `SELECT COUNT(DISTINCT word)::int AS count FROM word_applies WHERE status = 'pending'`,
      ),
      this.count(
        `SELECT COUNT(DISTINCT word)::int AS count FROM word_applies WHERE status = 'auto_merged'`,
      ),
      this.count('SELECT COUNT(*)::int AS count FROM matches WHERE "endedAt" >= $1', [
        dayStart,
      ]),
      this.count('SELECT COUNT(*)::int AS count FROM daily_attempts WHERE date = $1', [
        cstDate,
      ]),
    ])

    return {
      usersTotal,
      usersToday,
      users7d,
      collectedWords,
      dictionaryTotal,
      wordApplyPending,
      wordApplyAutoMerged,
      matchesToday,
      dailyAttemptsToday,
    }
  }

  async trends(query: AdminDashboardTrendQueryDto): Promise<{
    days: number
    items: DashboardTrendItem[]
  }> {
    const days = query.days ?? 7
    const endDate = cstToday()
    const startDate = cstDateDaysAgo(days - 1)
    const startUtc = cstDayStartUtc(startDate)

    const rows = await this.dataSource.query<TrendRow[]>(
      `WITH days AS (
         SELECT generate_series($1::date, $2::date, interval '1 day')::date AS date
       ),
       u AS (
         SELECT (("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Shanghai')::date AS date,
                COUNT(*)::int AS cnt
         FROM users WHERE "createdAt" >= $3::timestamp GROUP BY 1
       ),
       w AS (
         SELECT ((created_at AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Shanghai')::date AS date,
                COUNT(*)::int AS cnt
         FROM word_applies WHERE created_at >= $3::timestamp GROUP BY 1
       ),
       m AS (
         SELECT ("endedAt" AT TIME ZONE 'Asia/Shanghai')::date AS date,
                COUNT(*)::int AS cnt
         FROM matches WHERE "endedAt" >= $4::timestamptz GROUP BY 1
       ),
       f AS (
         SELECT ((first_found_at AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Shanghai')::date AS date,
                COUNT(*)::int AS cnt
         FROM user_found_words WHERE first_found_at >= $3::timestamp GROUP BY 1
       ),
       da AS (
         SELECT date, COUNT(*)::int AS cnt
         FROM daily_attempts WHERE date >= $1::date AND date <= $2::date GROUP BY 1
       )
       SELECT to_char(days.date, 'YYYY-MM-DD') AS "date",
              COALESCE(u.cnt, 0)::int AS "newUsers",
              COALESCE(w.cnt, 0)::int AS "wordApplies",
              COALESCE(m.cnt, 0)::int AS "matches",
              COALESCE(f.cnt, 0)::int AS "foundWords",
              COALESCE(da.cnt, 0)::int AS "dailyAttempts"
       FROM days
       LEFT JOIN u ON u.date = days.date
       LEFT JOIN w ON w.date = days.date
       LEFT JOIN m ON m.date = days.date
       LEFT JOIN f ON f.date = days.date
       LEFT JOIN da ON da.date = days.date
       ORDER BY days.date`,
      // $3 用于 timestamp（UTC 墙钟）列，$4 用于 timestamptz 列，避免依赖会话时区
      [startDate, endDate, startUtc, startUtc],
    )

    return {
      days,
      items: rows.map((row) => ({
        date: row.date,
        newUsers: toNumber(row.newUsers),
        wordApplies: toNumber(row.wordApplies),
        matches: toNumber(row.matches),
        foundWords: toNumber(row.foundWords),
        dailyAttempts: toNumber(row.dailyAttempts),
      })),
    }
  }

  private async count(sql: string, params: unknown[] = []): Promise<number> {
    const rows = await this.dataSource.query<CountRow[]>(sql, params)
    return toNumber(rows[0]?.count)
  }
}
