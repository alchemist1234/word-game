import type { Repository } from 'typeorm'
import type Redis from 'ioredis'
import {
  DICTIONARY_VERSION_KEY,
  DictionaryService,
} from './dictionary.service'
import type { DictionaryEntity } from './dictionary.entity'

function makeEntity(overrides: Partial<DictionaryEntity> = {}): DictionaryEntity {
  return {
    word: '测试',
    length: 2,
    frequency: 100,
    rarity: 'common',
    tags: [],
    chars: ['测', '试'],
    meaning: null,
    ...overrides,
  }
}

function makeService(options: {
  entities?: DictionaryEntity[]
  sharedVersion?: string | null
  nextVersion?: number
} = {}): {
  service: DictionaryService
  find: jest.Mock
  set: jest.Mock
  incr: jest.Mock
  publish: jest.Mock
} {
  const find = jest.fn(async () => options.entities ?? [makeEntity()])
  const get = jest.fn(async () => options.sharedVersion ?? null)
  const set = jest.fn(async () => 'OK')
  const incr = jest.fn(async () => options.nextVersion ?? 2)
  const publish = jest.fn(async () => 1)
  const duplicate = jest.fn()
  const repo = { find } as unknown as Repository<DictionaryEntity>
  const redis = {
    get,
    set,
    incr,
    publish,
    duplicate,
  } as unknown as Redis
  return {
    service: new DictionaryService(repo, redis),
    find,
    set,
    incr,
    publish,
  }
}

describe('DictionaryService 版本与热刷新', () => {
  it('refresh 重载词库、递增版本并广播', async () => {
    const { service, find, incr, publish } = makeService({ nextVersion: 7 })
    const listener = jest.fn()
    service.onUpdated(listener)

    const version = await service.refresh({ immediatePoolRebuild: true })

    expect(version).toBe(7)
    expect(find).toHaveBeenCalledTimes(1)
    expect(incr).toHaveBeenCalledWith(DICTIONARY_VERSION_KEY)
    expect(publish).toHaveBeenCalledTimes(1)
    const [channel, payload] = publish.mock.calls[0] as [string, string]
    expect(channel).toContain('dictionary:updated')
    const message = JSON.parse(payload) as {
      version: number
      origin: string
      immediatePoolRebuild: boolean
    }
    expect(message.version).toBe(7)
    expect(message.immediatePoolRebuild).toBe(true)
    expect(listener).toHaveBeenCalledWith(7, true)
    expect(service.findByWord('测试')).not.toBeNull()
  })

  it('默认 refresh 仍广播缓存同步，但不要求重建网格池', async () => {
    const { service, publish } = makeService({ nextVersion: 3 })
    const listener = jest.fn()
    service.onUpdated(listener)

    const version = await service.refresh()

    expect(version).toBe(3)
    expect(publish).toHaveBeenCalledTimes(1)
    const [, payload] = publish.mock.calls[0] as [string, string]
    const message = JSON.parse(payload) as { immediatePoolRebuild: boolean }
    expect(message.immediatePoolRebuild).toBe(false)
    expect(listener).toHaveBeenCalledWith(3, false)
  })

  it('syncIfStale 发现共享版本变化时重载，本地已同步则不重复重载', async () => {
    const { service, find } = makeService({ sharedVersion: '5' })
    const listener = jest.fn()
    service.onUpdated(listener)

    const version = await service.syncIfStale()
    expect(version).toBe(5)
    expect(find).toHaveBeenCalledTimes(1)
    expect(listener).toHaveBeenCalledWith(5, false)

    find.mockClear()
    const again = await service.syncIfStale()
    expect(again).toBe(5)
    expect(find).not.toHaveBeenCalled()
  })

  it('currentVersion 在版本键缺失时初始化为 1', async () => {
    const { service, set } = makeService({ sharedVersion: null })

    const version = await service.currentVersion()

    expect(version).toBe(1)
    expect(set).toHaveBeenCalledWith(DICTIONARY_VERSION_KEY, '1', 'NX')
  })
})
