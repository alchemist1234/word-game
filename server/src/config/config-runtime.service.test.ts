import type { Repository } from 'typeorm'
import { ConfigRuntimeService } from './config-runtime.service'
import type { ConfigVersionEntity } from './config-version.entity'
import { configChecksum } from './config.namespaces'

const VALID_LEVELS = [
  {
    id: '1-1',
    chapter: 1,
    level: 1,
    title: 't',
    size: 4,
    difficulty: 'easy',
    objective: { type: 'score', target: 100 },
    stars: [1, 2, 3],
    duration: 60,
  },
]

function makeRow(
  overrides: Partial<ConfigVersionEntity> = {},
): ConfigVersionEntity {
  const row = {
    id: 1,
    namespace: 'levels',
    version: 2,
    status: 'published',
    payload: VALID_LEVELS,
    publishedAt: new Date('2026-11-01T00:00:00Z'),
    ...overrides,
  } as ConfigVersionEntity
  row.checksum = overrides.checksum ?? configChecksum(row.payload)
  return row
}

function makeService(): {
  service: ConfigRuntimeService
  repo: { find: jest.Mock; findOne: jest.Mock }
} {
  const repo = {
    find: jest.fn(async () => [] as ConfigVersionEntity[]),
    findOne: jest.fn(async () => null as ConfigVersionEntity | null),
  }
  const service = new ConfigRuntimeService(
    repo as unknown as Repository<ConfigVersionEntity>,
  )
  return { service, repo }
}

describe('ConfigRuntimeService', () => {
  it('serves published payloads and falls back to file defaults otherwise', async () => {
    const { service, repo } = makeService()
    const fallback = ['file-default']
    repo.find.mockResolvedValueOnce([
      makeRow(),
    ])
    await service.reload()
    expect(service.get('levels', fallback)).toHaveLength(1)
    expect(service.get('items', fallback)).toEqual(fallback)
    expect(service.currentVersion('levels')).toBe(2)
    expect(service.currentVersion('items')).toBeNull()
  })

  it('ignores invalid published payloads and keeps the previous snapshot', async () => {
    const { service, repo } = makeService()
    repo.find.mockResolvedValueOnce([makeRow({ payload: [] })])
    await service.reload()
    expect(service.get('levels', ['fallback'])).toEqual(['fallback'])

    const valid = makeRow({ version: 3 })
    repo.findOne.mockResolvedValueOnce(valid)
    await service.refreshNamespace('levels')
    expect(service.currentVersion('levels')).toBe(3)
  })

  it('rejects a payload whose checksum does not match the stored one', async () => {
    const { service, repo } = makeService()
    repo.find.mockResolvedValueOnce([makeRow({ checksum: 'tampered' })])
    await service.reload()
    expect(service.currentVersion('levels')).toBeNull()
  })

  it('keeps the previous snapshot when the database query fails', async () => {
    const { service, repo } = makeService()
    repo.find.mockResolvedValueOnce([makeRow()])
    await service.reload()
    repo.find.mockRejectedValueOnce(new Error('db down'))
    await service.reload()
    expect(service.currentVersion('levels')).toBe(2)
  })

  it('drops the namespace when no published version exists', async () => {
    const { service, repo } = makeService()
    repo.find.mockResolvedValueOnce([makeRow()])
    await service.reload()
    expect(service.currentVersion('levels')).toBe(2)
    repo.findOne.mockResolvedValueOnce(null)
    await service.refreshNamespace('levels')
    expect(service.currentVersion('levels')).toBeNull()
  })
})
