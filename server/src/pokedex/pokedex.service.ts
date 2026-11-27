import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { In, Repository } from 'typeorm'
import { UserFoundWordEntity } from '../user/user-found-word.entity'
import { DictionaryEntity } from '../dictionary/dictionary.entity'
import {
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  RARITY_ORDER,
  UNKNOWN_RARITY_RANK,
} from './constants'
import type { GetPokedexQueryDto } from './dto'
import type { Rarity } from '../grid-gen/types'

const POKEDEX_TITLES = [
  { threshold: 100, title: '初识字海' },
  { threshold: 500, title: '词海泛舟' },
  { threshold: 1000, title: '博览群书' },
  { threshold: 5000, title: '万词户侯' },
]

@Injectable()
export class PokedexService {
  constructor(
    @InjectRepository(UserFoundWordEntity)
    private readonly foundWordRepo: Repository<UserFoundWordEntity>,
    @InjectRepository(DictionaryEntity)
    private readonly dictRepo: Repository<DictionaryEntity>,
  ) {}

  async getPokedex(
    userId: number,
    query?: Partial<GetPokedexQueryDto>,
  ): Promise<{
    words: Array<{
      word: string
      rarity: string
      foundCount: number
      firstFoundAt: Date
      meaning?: string | null
      tags?: string[]
      length?: number
    }>
    total: number
    collected: number
    filtered: number
    page: number
    pageSize: number
    hasMore: boolean
    groups?: Array<{
      key: string
      count: number
      words: Array<{
        word: string
        rarity: string
        foundCount: number
        firstFoundAt: Date
        meaning?: string | null
        tags?: string[]
        length?: number
      }>
    }>
  }> {
    const words = await this.foundWordRepo.find({ where: { userId } })
    words.sort((a, b) => {
      const rarityDiff =
        (RARITY_ORDER[a.rarity as Rarity] ?? UNKNOWN_RARITY_RANK) -
        (RARITY_ORDER[b.rarity as Rarity] ?? UNKNOWN_RARITY_RANK)
      if (rarityDiff !== 0) return rarityDiff
      if (a.word < b.word) return -1
      if (a.word > b.word) return 1
      return 0
    })
    const total = await this.dictRepo.count()
    // enrich with meaning/tags/length from dictionary
    const dictMap = new Map<string, DictionaryEntity>()
    if (words.length > 0) {
      const wordValues = words.map((word) => word.word)
      const dictWords = await this.dictRepo.find({
        where: { word: In(wordValues) },
      })
      // 不在词库中的历史词按无释义处理，避免一次 miss 触发 2 万行全表加载。
      for (const d of dictWords) dictMap.set(d.word, d)
    }
    let enriched = words.map((w) => {
      const d = dictMap.get(w.word)
      return {
        word: w.word,
        rarity: w.rarity,
        foundCount: w.foundCount,
        firstFoundAt: w.firstFoundAt,
        meaning: d?.meaning ?? null,
        tags: d?.tags ?? [],
        length: d?.length ?? w.word.length,
      }
    })
    // filter
    if (query?.rarity) enriched = enriched.filter((w) => w.rarity === query.rarity)
    if (query?.tag) enriched = enriched.filter((w) => (w.tags ?? []).includes(query.tag!))

    const parsedPageSize = Number(query?.pageSize)
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(
        1,
        Number.isInteger(parsedPageSize) && parsedPageSize > 0
          ? parsedPageSize
          : DEFAULT_PAGE_SIZE,
      ),
    )
    const filtered = enriched.length
    const totalPages = Math.max(1, Math.ceil(filtered / pageSize))
    const parsedPage = Number(query?.page)
    const page = Math.min(
      totalPages,
      Math.max(
        1,
        Number.isInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1,
      ),
    )
    const start = (page - 1) * pageSize
    const pageWords = enriched.slice(start, start + pageSize)
    const hasMore = start + pageSize < filtered

    type EnrichedWord = (typeof enriched)[number]
    let groups:
      | Array<{ key: string; count: number; words: EnrichedWord[] }>
      | undefined
    if (query?.groupBy) {
      const groupBy = query.groupBy
      const groupKeysOf = (word: EnrichedWord): string[] => {
        if (groupBy === 'tag') {
          return word.tags && word.tags.length > 0 ? word.tags : ['其他']
        }
        if (groupBy === 'length') {
          return [String(word.length ?? word.word.length)]
        }
        return [word.rarity]
      }
      const buildGroupMap = (list: EnrichedWord[]): Map<string, EnrichedWord[]> => {
        const map = new Map<string, EnrichedWord[]>()
        for (const word of list) {
          for (const key of groupKeysOf(word)) {
            const bucket = map.get(key)
            if (bucket) bucket.push(word)
            else map.set(key, [word])
          }
        }
        return map
      }
      const fullCounts = new Map<string, number>()
      for (const word of enriched) {
        for (const key of groupKeysOf(word)) {
          fullCounts.set(key, (fullCounts.get(key) ?? 0) + 1)
        }
      }
      const pageMap = buildGroupMap(pageWords)
      groups = [...fullCounts.entries()]
        .map(([key, count]) => ({
          key,
          count,
          words: pageMap.get(key) ?? [],
        }))
        .filter((group) => group.words.length > 0)
    }
    return {
      // 分组时只下发当前页的分组词，count 仍为全量分组数。
      words: groups ? [] : pageWords,
      total,
      collected: words.length,
      filtered,
      page,
      pageSize,
      hasMore,
      ...(groups ? { groups } : {}),
    }
  }

  async getTitles(userId: number): Promise<{
    titles: Array<{ threshold: number; title: string; unlocked: boolean }>
    collected: number
  }> {
    const collected = await this.foundWordRepo.count({ where: { userId } })
    return {
      collected,
      titles: POKEDEX_TITLES.map((t) => ({ ...t, unlocked: collected >= t.threshold })),
    }
  }
}
