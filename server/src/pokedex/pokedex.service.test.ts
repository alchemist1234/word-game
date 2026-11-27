import type { Repository } from 'typeorm'
import { PokedexService } from './pokedex.service'
import type { UserFoundWordEntity } from '../user/user-found-word.entity'
import type { DictionaryEntity } from '../dictionary/dictionary.entity'

function createService(
  found: UserFoundWordEntity[],
  dict: DictionaryEntity[],
): { service: PokedexService; dictRepo: Repository<DictionaryEntity> } {
  const foundRepo = {
    find: jest.fn(async () => found),
    count: jest.fn(async () => found.length),
  } as unknown as Repository<UserFoundWordEntity>
  const dictRepo = {
    count: jest.fn(async () => dict.length),
    find: jest.fn(async () => dict),
  } as unknown as Repository<DictionaryEntity>
  return { service: new PokedexService(foundRepo, dictRepo), dictRepo }
}

const foundWord = (
  word: string,
  rarity: string,
): UserFoundWordEntity =>
  ({
    word,
    rarity,
    foundCount: 1,
    firstFoundAt: new Date('2026-01-01T00:00:00Z'),
  }) as UserFoundWordEntity

const dictionaryWord = (
  word: string,
  rarity: string,
  tags: string[] = [],
): DictionaryEntity =>
  ({
    word,
    rarity,
    length: word.length,
    meaning: `${word}释义`,
    tags,
  }) as DictionaryEntity

describe('PokedexService', () => {
  it('groupBy 时 words 为空，groups 包含全部词', async () => {
    const { service } = createService(
      [foundWord('春风', 'common'), foundWord('春色满园', 'idiom')],
      [dictionaryWord('春风', 'common'), dictionaryWord('春色满园', 'idiom', ['成语'])],
    )
    const result = await service.getPokedex(1, { groupBy: 'rarity' })
    expect(result.words).toEqual([])
    expect(result.groups?.map((group) => group.key).sort()).toEqual([
      'common',
      'idiom',
    ])
    expect(result.groups?.reduce((sum, group) => sum + group.count, 0)).toBe(2)
    expect(result.collected).toBe(2)
  })

  it('tag 分组支持一词多组', async () => {
    const { service } = createService(
      [foundWord('春风', 'common')],
      [dictionaryWord('春风', 'common', ['自然', '节气'])],
    )
    const result = await service.getPokedex(1, { groupBy: 'tag' })
    const keys = result.groups?.map((group) => group.key) ?? []
    expect(keys).toHaveLength(2)
    expect(keys).toEqual(expect.arrayContaining(['自然', '节气']))
    expect(result.groups?.every((group) => group.words.length === 1)).toBe(true)
  })

  it('分页返回当前页、总量与 hasMore', async () => {
    const words = ['一', '二', '三', '四', '五']
    const { service } = createService(
      words.map((word) => foundWord(word, 'common')),
      words.map((word) => dictionaryWord(word, 'common')),
    )
    const second = await service.getPokedex(1, { page: 2, pageSize: 2 })
    expect(second.words).toHaveLength(2)
    expect(second.page).toBe(2)
    expect(second.pageSize).toBe(2)
    expect(second.filtered).toBe(5)
    expect(second.collected).toBe(5)
    expect(second.hasMore).toBe(true)

    const last = await service.getPokedex(1, { page: 3, pageSize: 2 })
    expect(last.words).toHaveLength(1)
    expect(last.hasMore).toBe(false)
  })

  it('分组分页时 count 为全量、words 为当前页', async () => {
    const words = ['一', '二', '三', '四', '五']
    const { service } = createService(
      words.map((word) => foundWord(word, 'common')),
      words.map((word) => dictionaryWord(word, 'common')),
    )
    const result = await service.getPokedex(1, {
      groupBy: 'rarity',
      page: 2,
      pageSize: 2,
    })
    expect(result.words).toEqual([])
    expect(result.groups).toHaveLength(1)
    expect(result.groups?.[0].count).toBe(5)
    expect(result.groups?.[0].words).toHaveLength(2)
  })

  it('词库缺失的历史词降级为无释义，不触发全表加载', async () => {
    const { service, dictRepo } = createService(
      [foundWord('旧词', 'normal')],
      [],
    )
    const result = await service.getPokedex(1)
    expect(result.words[0]).toMatchObject({
      word: '旧词',
      meaning: null,
      tags: [],
      length: 2,
    })
    expect(dictRepo.find).toHaveBeenCalledTimes(1)
  })
})
