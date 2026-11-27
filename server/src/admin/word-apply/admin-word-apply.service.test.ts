import type { DataSource, EntityManager } from 'typeorm'
import { AdminWordApplyService } from './admin-word-apply.service'
import type { DictionaryService } from '../../dictionary/dictionary.service'
import type { AdminAuditService } from '../audit/admin-audit.service'
import type { AdminPrincipal } from '../common/admin-principal'

const PRINCIPAL: AdminPrincipal = {
  id: 9,
  username: 'reviewer1',
  displayName: '审核员',
  role: 'reviewer',
  roleCodes: ['reviewer'],
  permissions: ['word_apply.read', 'word_apply.review'],
  mfaEnabled: true,
}

const META = { ip: '10.0.0.1', userAgent: 'jest' }

interface ApplyRowState {
  id: number
  status: string
}

interface DictionaryRowState {
  word: string
  tags: string[]
  length: number
  rarity: string
  meaning: string | null
  frequency: number
}

function makeService(seed?: {
  rows?: ApplyRowState[]
  dictionary?: DictionaryRowState[]
  detailRows?: Array<Record<string, unknown>>
}): {
  service: AdminWordApplyService
  rows: ApplyRowState[]
  dictionary: DictionaryRowState[]
  audit: { log: jest.Mock }
  dictionaryService: { refresh: jest.Mock }
  manager: EntityManager
} {
  const rows = seed?.rows ?? [{ id: 1, status: 'pending' }]
  const dictionary = seed?.dictionary ?? []
  let detailRows = seed?.detailRows ?? []
  const auditLog = { log: jest.fn(async () => undefined) }
  const dictionaryService = { refresh: jest.fn(async () => undefined) }

  const managerQuery = jest.fn(
    async (sql: string, params: unknown[]): Promise<unknown> => {
      if (sql.includes('SELECT id, status FROM word_applies')) {
        return rows.map((row) => ({ ...row }))
      }
      if (sql.includes('SELECT word FROM dictionary')) {
        const word = String(params[0])
        return dictionary.filter((row) => row.word === word).map((row) => ({ word: row.word }))
      }
      if (sql.includes('INSERT INTO dictionary')) {
        const word = String(params[0])
        if (!dictionary.some((row) => row.word === word)) {
          dictionary.push({
            word,
            length: word.length,
            rarity: 'normal',
            tags: ['player-suggest'],
            meaning: null,
            frequency: 0.02,
          })
        }
        return []
      }
      if (sql.includes('UPDATE word_applies')) {
        const status = String(params[1])
        const onlyReviewable = sql.includes('status IN')
        for (const row of rows) {
          if (!onlyReviewable || row.status === 'pending' || row.status === 'auto_merged') {
            row.status = status
          }
        }
        return []
      }
      if (sql.includes('DELETE FROM dictionary')) {
        const word = String(params[0])
        const before = dictionary.length
        for (let i = dictionary.length - 1; i >= 0; i -= 1) {
          const row = dictionary[i]
          if (row.word === word && row.tags.includes('player-suggest')) {
            dictionary.splice(i, 1)
          }
        }
        return before === dictionary.length ? [] : [{ word }]
      }
      throw new Error(`unexpected manager SQL: ${sql}`)
    },
  )

  const manager = { query: managerQuery } as unknown as EntityManager
  const dataSource = {
    transaction: jest.fn(
      async (callback: (value: EntityManager) => Promise<unknown>) => callback(manager),
    ),
    query: jest.fn(async (sql: string, params: unknown[]): Promise<unknown> => {
      if (sql.includes('COUNT(DISTINCT a.word)')) {
        return [{ total: String(rows.length) }]
      }
      if (sql.includes('COUNT(*)::int AS "applicationCount"')) {
        const status = String(params[0])
        const filtered = rows.filter((row) => row.status === status)
        if (filtered.length === 0) return []
        const word = String((seed?.detailRows?.[0]?.word as string | undefined) ?? '测试词')
        return [
          {
            word,
            status,
            applicationCount: String(filtered.length),
            supporters: String(filtered.length),
            firstAppliedAt: new Date('2026-11-01T00:00:00Z'),
            lastAppliedAt: new Date('2026-11-02T00:00:00Z'),
            inDictionary: dictionary.length > 0,
          },
        ]
      }
      if (sql.includes('LEFT JOIN users u')) {
        return detailRows
      }
      if (sql.includes('FROM dictionary WHERE word')) {
        return dictionary.filter((row) => row.word === String(params[0]))
      }
      if (sql.includes('COUNT(DISTINCT user_id)')) {
        return [{ total: String(detailRows.length) }]
      }
      throw new Error(`unexpected dataSource SQL: ${sql}`)
    }),
  } as unknown as DataSource

  const service = new AdminWordApplyService(
    dataSource,
    dictionaryService as unknown as DictionaryService,
    auditLog as unknown as AdminAuditService,
  )
  return { service, rows, dictionary, audit: auditLog, dictionaryService, manager }
}

describe('AdminWordApplyService approve', () => {
  it('approves pending rows, creates the dictionary entry and audits in-transaction', async () => {
    const ctx = makeService()
    const result = await ctx.service.approve('测试词', '词形正确', PRINCIPAL, META)
    expect(result).toMatchObject({
      status: 'approved',
      dictionaryCreated: true,
      refreshWarning: false,
      idempotent: false,
    })
    expect(ctx.rows[0].status).toBe('approved')
    expect(ctx.dictionary).toHaveLength(1)
    expect(ctx.dictionary[0].tags).toEqual(['player-suggest'])
    expect(ctx.dictionaryService.refresh).toHaveBeenCalledTimes(1)
    expect(ctx.audit.log).toHaveBeenCalledWith(
      ctx.manager,
      expect.objectContaining({
        action: 'word_apply.approve',
        targetId: '测试词',
        after: expect.objectContaining({ status: 'approved' }),
      }),
    )
  })

  it('keeps an existing official dictionary entry untouched', async () => {
    const ctx = makeService({
      dictionary: [
        {
          word: '测试词',
          tags: ['idiom'],
          length: 3,
          rarity: 'idiom',
          meaning: '官方释义',
          frequency: 0.5,
        },
      ],
    })
    const result = await ctx.service.approve('测试词', undefined, PRINCIPAL, META)
    expect(result.dictionaryCreated).toBe(false)
    expect(ctx.dictionary[0]).toMatchObject({ rarity: 'idiom', tags: ['idiom'] })
  })

  it('is idempotent when the word is already approved', async () => {
    const ctx = makeService({ rows: [{ id: 1, status: 'approved' }] })
    const result = await ctx.service.approve('测试词', undefined, PRINCIPAL, META)
    expect(result).toMatchObject({ status: 'approved', idempotent: true })
    expect(ctx.audit.log).not.toHaveBeenCalled()
    expect(ctx.dictionaryService.refresh).not.toHaveBeenCalled()
  })

  it('refuses to approve an already rejected word', async () => {
    const ctx = makeService({ rows: [{ id: 1, status: 'rejected' }] })
    await expect(
      ctx.service.approve('测试词', undefined, PRINCIPAL, META),
    ).rejects.toMatchObject({ code: 'WORD_APPLY_ALREADY_REJECTED', status: 409 })
    expect(ctx.audit.log).not.toHaveBeenCalled()
  })

  it('re-reviews only reviewable rows when a rejected word is applied again', async () => {
    const ctx = makeService({
      rows: [
        { id: 1, status: 'rejected' },
        { id: 2, status: 'pending' },
      ],
    })
    const result = await ctx.service.approve('测试词', undefined, PRINCIPAL, META)
    expect(result).toMatchObject({ status: 'approved', idempotent: false })
    expect(ctx.rows.find((row) => row.id === 1)?.status).toBe('rejected')
    expect(ctx.rows.find((row) => row.id === 2)?.status).toBe('approved')
    expect(ctx.dictionary).toHaveLength(1)
  })

  it('returns 404 when the word has no applications', async () => {
    const ctx = makeService({ rows: [] })
    await expect(
      ctx.service.approve('测试词', undefined, PRINCIPAL, META),
    ).rejects.toMatchObject({ code: 'WORD_APPLY_NOT_FOUND', status: 404 })
  })

  it('flags refreshWarning when the cache rebuild fails after commit', async () => {
    const ctx = makeService()
    ctx.dictionaryService.refresh.mockRejectedValueOnce(new Error('boom'))
    const result = await ctx.service.approve('测试词', undefined, PRINCIPAL, META)
    expect(result.refreshWarning).toBe(true)
    expect(ctx.rows[0].status).toBe('approved')
  })
})

describe('AdminWordApplyService reject', () => {
  it('rejects pending rows without touching the dictionary', async () => {
    const ctx = makeService({
      dictionary: [
        {
          word: '测试词',
          tags: ['idiom'],
          length: 3,
          rarity: 'idiom',
          meaning: null,
          frequency: 0.3,
        },
      ],
    })
    const result = await ctx.service.reject('测试词', '词形不规范', PRINCIPAL, META)
    expect(result).toMatchObject({ status: 'rejected', dictionaryDeleted: false })
    expect(ctx.dictionary).toHaveLength(1)
    expect(ctx.rows[0].status).toBe('rejected')
    expect(ctx.audit.log).toHaveBeenCalledWith(
      ctx.manager,
      expect.objectContaining({ action: 'word_apply.reject', note: '词形不规范' }),
    )
  })

  it('deletes only player-suggest entries for auto_merged words', async () => {
    const ctx = makeService({
      rows: [{ id: 1, status: 'auto_merged' }],
      dictionary: [
        {
          word: '测试词',
          tags: ['player-suggest'],
          length: 3,
          rarity: 'normal',
          meaning: null,
          frequency: 0.02,
        },
      ],
    })
    const result = await ctx.service.reject('测试词', '重复词', PRINCIPAL, META)
    expect(result.dictionaryDeleted).toBe(true)
    expect(ctx.dictionary).toHaveLength(0)
    expect(ctx.dictionaryService.refresh).toHaveBeenCalledTimes(1)
  })

  it('keeps official entries for auto_merged words', async () => {
    const ctx = makeService({
      rows: [{ id: 1, status: 'auto_merged' }],
      dictionary: [
        {
          word: '测试词',
          tags: ['idiom'],
          length: 3,
          rarity: 'idiom',
          meaning: null,
          frequency: 0.3,
        },
      ],
    })
    const result = await ctx.service.reject('测试词', '重复词', PRINCIPAL, META)
    expect(result.dictionaryDeleted).toBe(false)
    expect(ctx.dictionary).toHaveLength(1)
    expect(ctx.dictionaryService.refresh).not.toHaveBeenCalled()
  })

  it('refuses to reject an approved word', async () => {
    const ctx = makeService({ rows: [{ id: 1, status: 'approved' }] })
    await expect(
      ctx.service.reject('测试词', '原因', PRINCIPAL, META),
    ).rejects.toMatchObject({ code: 'WORD_APPLY_ALREADY_APPROVED', status: 409 })
  })

  it('rejects only the reviewable rows of a re-applied word', async () => {
    const ctx = makeService({
      rows: [
        { id: 1, status: 'rejected' },
        { id: 2, status: 'pending' },
      ],
    })
    const result = await ctx.service.reject('测试词', '原因', PRINCIPAL, META)
    expect(result.idempotent).toBe(false)
    expect(ctx.rows.every((row) => row.status === 'rejected')).toBe(true)
  })

  it('is idempotent when already rejected', async () => {
    const ctx = makeService({ rows: [{ id: 1, status: 'rejected' }] })
    const result = await ctx.service.reject('测试词', '原因', PRINCIPAL, META)
    expect(result.idempotent).toBe(true)
    expect(ctx.audit.log).not.toHaveBeenCalled()
  })
})

describe('AdminWordApplyService list & detail', () => {
  it('defaults to pending and maps aggregated numbers', async () => {
    const ctx = makeService({
      detailRows: [{ word: '春暖花开' }],
    })
    const result = await ctx.service.list({ page: 1, pageSize: 20 })
    expect(result.page).toBe(1)
    expect(result.list[0]).toMatchObject({
      word: '春暖花开',
      status: 'pending',
      supporters: 1,
      applicationCount: 1,
      inDictionary: false,
    })
  })

  it('returns applications with grid snapshot and dictionary state', async () => {
    const ctx = makeService({
      dictionary: [
        {
          word: '春暖花开',
          tags: ['player-suggest'],
          length: 4,
          rarity: 'normal',
          meaning: null,
          frequency: 0.02,
        },
      ],
      detailRows: [
        {
          id: 3,
          status: 'pending',
          userId: '42',
          nickname: '玩家42',
          source: 'game',
          matchSessionId: 's-1',
          gridSeed: 'g-1',
          gridSnapshot: [['春', '暖'], ['花', '开']],
          cells: [{ row: 0, col: 0 }],
          createdAt: new Date('2026-11-01T00:00:00Z'),
          reviewedBy: null,
          reviewedAt: null,
          reviewNote: null,
        },
      ],
    })
    const detail = await ctx.service.detail('春暖花开')
    expect(detail).toMatchObject({
      word: '春暖花开',
      status: 'pending',
      supporters: 1,
      applicationCount: 1,
      reviewedBy: null,
    })
    expect(detail.dictionary).toMatchObject({ word: '春暖花开', rarity: 'normal' })
    expect(detail.applications[0]).toMatchObject({
      userId: 42,
      nickname: '玩家42',
      gridSnapshot: [
        ['春', '暖'],
        ['花', '开'],
      ],
    })
  })

  it('returns 404 for unknown words', async () => {
    const ctx = makeService({ detailRows: [] })
    await expect(ctx.service.detail('不存在')).rejects.toMatchObject({
      code: 'WORD_APPLY_NOT_FOUND',
    })
  })
})
