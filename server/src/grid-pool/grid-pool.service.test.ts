jest.mock('uuid', () => ({
  v4: jest.fn(() => '00000000-0000-4000-8000-000000000000'),
}))

import type { Repository } from 'typeorm'
import type Redis from 'ioredis'
import { GridPoolService } from './grid-pool.service'
import type { GridPoolEntity } from './grid-pool.entity'
import type { DictionaryService } from '../dictionary/dictionary.service'

jest.mock('../grid-gen/grid-gen', () => ({
  generateGrid: jest.fn(() => ({
    size: 4,
    grid: [
      ['测', '试'],
      ['词', '库'],
    ],
    targetWords: ['测试'],
    potentialCount: 1,
    potentialWords: ['测试'],
  })),
}))

function makeService(options: {
  dictionaryVersion: number
  poolVersion: string | null
}): {
  service: GridPoolService
  repo: { delete: jest.Mock; create: jest.Mock; save: jest.Mock }
  redis: {
    set: jest.Mock
    get: jest.Mock
    del: jest.Mock
    llen: jest.Mock
    rpush: jest.Mock
    eval: jest.Mock
  }
} {
  const repo = {
    delete: jest.fn(async () => ({ affected: 0 })),
    create: jest.fn((value: Partial<GridPoolEntity>) => value),
    save: jest.fn(async (value: GridPoolEntity) => value),
    findOne: jest.fn(async () => null),
    update: jest.fn(async () => ({ affected: 1 })),
  }
  const redis = {
    set: jest.fn(async () => 'OK'),
    get: jest.fn(async () => options.poolVersion),
    del: jest.fn(async () => 1),
    llen: jest.fn(async () => 0),
    rpush: jest.fn(async () => 1),
    eval: jest.fn(async () => 1),
  }
  const dictionary = {
    syncIfStale: jest.fn(async () => options.dictionaryVersion),
    currentVersion: jest.fn(async () => options.dictionaryVersion),
    wordCount: jest.fn(() => 1),
    loadAll: jest.fn(async () => ({ words: [{ word: '测试' }], trie: {} })),
  }
  return {
    service: new GridPoolService(
      repo as unknown as Repository<GridPoolEntity>,
      dictionary as unknown as DictionaryService,
      redis as unknown as Redis,
    ),
    repo,
    redis,
  }
}

describe('GridPoolService 词库版本对账', () => {
  it('版本不一致时清空可用池、记录新版本并重建', async () => {
    const { service, repo, redis } = makeService({
      dictionaryVersion: 2,
      poolVersion: '1',
    })

    await service.replenishIfNeeded()

    expect(repo.delete).toHaveBeenCalledWith({ status: 'available' })
    expect(redis.del).toHaveBeenCalledWith(
      'grid_pool:easy',
      'grid_pool:standard',
      'grid_pool:hard',
    )
    expect(redis.set).toHaveBeenCalledWith('grid_pool:version', '2')
    expect(redis.rpush).toHaveBeenCalledTimes(60)
  })

  it('版本一致时不删除现有网格，只补足数量', async () => {
    const { service, repo, redis } = makeService({
      dictionaryVersion: 2,
      poolVersion: '2',
    })

    await service.replenishIfNeeded()

    expect(repo.delete).not.toHaveBeenCalled()
    expect(redis.del).not.toHaveBeenCalled()
    expect(redis.set).not.toHaveBeenCalledWith('grid_pool:version', '2')
    expect(redis.rpush).toHaveBeenCalledTimes(60)
  })
})
