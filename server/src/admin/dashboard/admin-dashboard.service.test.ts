import type { DataSource } from 'typeorm'
import { AdminDashboardService } from './admin-dashboard.service'
import { cstDateStr } from '../../common/time'

function makeService(): {
  service: AdminDashboardService
  dataSource: { query: jest.Mock }
} {
  const dataSource = {
    query: jest.fn(async (sql: string): Promise<unknown> => {
      if (sql.includes('WITH days AS')) {
        return [
          {
            date: '2026-11-21',
            newUsers: 0,
            wordApplies: 2,
            matches: 1,
            foundWords: 8,
            dailyAttempts: 3,
          },
        ]
      }
      if (sql.includes('COUNT(DISTINCT word)') && sql.includes("'pending'")) {
        return [{ count: 12 }]
      }
      if (sql.includes('COUNT(DISTINCT word)') && sql.includes("'auto_merged'")) {
        return [{ count: 3 }]
      }
      if (sql.includes('FROM user_found_words')) return [{ count: '161' }]
      if (sql.includes('FROM dictionary')) return [{ count: 20000 }]
      if (sql.includes('FROM matches')) return [{ count: 4 }]
      if (sql.includes('FROM daily_attempts')) return [{ count: 9 }]
      if (sql.includes('FROM users WHERE "createdAt"')) return [{ count: 2 }]
      if (sql.includes('FROM users')) return [{ count: 21 }]
      throw new Error(`unexpected dashboard SQL: ${sql}`)
    }),
  }
  return {
    service: new AdminDashboardService(dataSource as unknown as DataSource),
    dataSource,
  }
}

describe('AdminDashboardService', () => {
  it('maps summary counts to numbers', async () => {
    const { service } = makeService()
    await expect(service.summary()).resolves.toEqual({
      usersTotal: 21,
      usersToday: 2,
      users7d: 2,
      collectedWords: 161,
      dictionaryTotal: 20000,
      wordApplyPending: 12,
      wordApplyAutoMerged: 3,
      matchesToday: 4,
      dailyAttemptsToday: 9,
    })
  })

  it('queries trends with CST day boundaries and maps rows', async () => {
    const { service, dataSource } = makeService()
    const result = await service.trends({})
    expect(result.days).toBe(7)
    expect(result.items).toEqual([
      {
        date: '2026-11-21',
        newUsers: 0,
        wordApplies: 2,
        matches: 1,
        foundWords: 8,
        dailyAttempts: 3,
      },
    ])
    const args = dataSource.query.mock.calls.find(([sql]) =>
      String(sql).includes('WITH days AS'),
    ) as [string, unknown[]]
    const [startDate, endDate, startUtc] = args[1]
    expect(startDate).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(endDate).toBe(cstDateStr())
    expect(startUtc).toBeInstanceOf(Date)
  })

  it('supports 30-day trends', async () => {
    const { service, dataSource } = makeService()
    const result = await service.trends({ days: 30 })
    expect(result.days).toBe(30)
    const args = dataSource.query.mock.calls.find(([sql]) =>
      String(sql).includes('WITH days AS'),
    ) as [string, unknown[]]
    const start = new Date(`${String(args[1][0])}T00:00:00+08:00`)
    const end = new Date(`${String(args[1][1])}T00:00:00+08:00`)
    expect((end.getTime() - start.getTime()) / 86_400_000).toBe(29)
  })
})
