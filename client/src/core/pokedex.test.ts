import { describe, expect, it } from 'vitest'
import { mergePokedex } from './pokedex'
import type { PokedexResponse } from '../api'

const word = (text: string) => ({
  word: text,
  rarity: 'common',
  foundCount: 1,
  firstFoundAt: '2026-01-01T00:00:00Z',
})

const response = (overrides: Partial<PokedexResponse>): PokedexResponse => ({
  words: [],
  total: 10,
  collected: 5,
  filtered: 5,
  page: 1,
  pageSize: 2,
  hasMore: false,
  ...overrides,
})

describe('mergePokedex', () => {
  it('appends non-grouped words without duplicates', () => {
    const merged = mergePokedex(
      response({ words: [word('甲'), word('乙')], hasMore: true }),
      response({ words: [word('乙'), word('丙')], page: 2 }),
    )
    expect(merged.words.map((item) => item.word)).toEqual(['甲', '乙', '丙'])
  })

  it('merges groups, dedupes words and takes total counts', () => {
    const merged = mergePokedex(
      response({
        groups: [
          { key: 'common', count: 3, words: [word('甲')] },
          { key: 'idiom', count: 2, words: [] },
        ],
        hasMore: true,
      }),
      response({
        groups: [{ key: 'common', count: 3, words: [word('甲'), word('乙')] }],
        page: 2,
      }),
    )
    const common = merged.groups?.find((group) => group.key === 'common')
    expect(common?.count).toBe(3)
    expect(common?.words.map((item) => item.word)).toEqual(['甲', '乙'])
  })

  it('adds groups that first appear on a later page', () => {
    const merged = mergePokedex(
      response({ groups: [{ key: 'common', count: 1, words: [word('甲')] }] }),
      response({
        groups: [{ key: 'idiom', count: 1, words: [word('成语')] }],
        page: 2,
      }),
    )
    expect(merged.groups?.map((group) => group.key)).toEqual([
      'common',
      'idiom',
    ])
  })
})
