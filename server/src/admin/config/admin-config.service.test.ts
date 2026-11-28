import type { DataSource, EntityManager, Repository } from 'typeorm'
import { AdminConfigService } from './admin-config.service'
import type { ConfigVersionEntity } from '../../config/config-version.entity'
import type { ConfigRuntimeService } from '../../config/config-runtime.service'
import type { AdminAuditService } from '../audit/admin-audit.service'
import type { AdminPrincipal } from '../common/admin-principal'

const PRINCIPAL: AdminPrincipal = {
  id: 1,
  username: 'admin',
  displayName: '管理员',
  role: 'super_admin',
  roleCodes: ['super_admin'],
  permissions: ['config.read', 'config.edit', 'config.publish', 'config.rollback'],
  mfaEnabled: true,
}
const META = { ip: '10.0.0.1', userAgent: 'jest' }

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

function makeEntity(overrides: Partial<ConfigVersionEntity> = {}): ConfigVersionEntity {
  return {
    id: 2,
    namespace: 'levels',
    version: 2,
    status: 'draft',
    payload: VALID_LEVELS,
    checksum: 'checksum',
    createdBy: 1,
    createdAt: new Date('2026-11-01T00:00:00Z'),
    publishedBy: null,
    publishedAt: null,
    effectiveAt: null,
    rollbackFrom: null,
    note: null,
    ...overrides,
  } as ConfigVersionEntity
}

const VIEW_ROW = {
  id: '2',
  namespace: 'levels',
  version: 2,
  status: 'published',
  checksum: 'checksum',
  payloadSize: '120',
  createdBy: '1',
  createdByName: 'admin',
  createdAt: new Date('2026-11-01T00:00:00Z'),
  publishedBy: '1',
  publishedByName: 'admin',
  publishedAt: new Date('2026-11-01T00:00:00Z'),
  effectiveAt: null,
  rollbackFrom: null,
  note: null,
}

function makeService(options: {
  target?: ConfigVersionEntity
  published?: ConfigVersionEntity | null
}): {
  service: AdminConfigService
  manager: { query: jest.Mock; getRepository: jest.Mock }
  repo: {
    findOne: jest.Mock
    create: jest.Mock
    save: jest.Mock
    createQueryBuilder: jest.Mock
  }
  audit: { log: jest.Mock }
  runtime: { refreshNamespace: jest.Mock }
  dataSource: { query: jest.Mock; transaction: jest.Mock }
} {
  const repo = {
    findOne: jest.fn(async () => options.published ?? null),
    create: jest.fn((value: Partial<ConfigVersionEntity>) => makeEntity(value)),
    save: jest.fn(async (value: ConfigVersionEntity) => value),
    createQueryBuilder: jest.fn(),
  }
  const queryBuilder: Record<string, jest.Mock> = {}
  queryBuilder.setLock = jest.fn(() => queryBuilder)
  queryBuilder.where = jest.fn(() => queryBuilder)
  queryBuilder.getOne = jest.fn(async () => options.target ?? null)
  repo.createQueryBuilder = jest.fn(() => queryBuilder)

  const manager = {
    query: jest.fn(async (sql: string) => {
      if (sql.includes('MAX(version)')) return [{ max: 1 }]
      return undefined
    }),
    getRepository: jest.fn(() => repo),
  }
  const dataSource = {
    transaction: jest.fn(
      async (callback: (value: EntityManager) => Promise<unknown>) =>
        callback(manager as unknown as EntityManager),
    ),
    query: jest.fn(async (sql: string) => {
      if (sql.includes('GROUP BY namespace')) {
        return [
          {
            namespace: 'levels',
            latestVersion: 2,
            draftVersion: null,
            publishedVersion: 2,
            versionCount: '2',
          },
        ]
      }
      if (sql.includes('WHERE status = \'published\'')) {
        return [{ namespace: 'levels', publishedAt: new Date('2026-11-01T00:00:00Z') }]
      }
      return [VIEW_ROW]
    }),
  }
  const runtime = { refreshNamespace: jest.fn(async () => undefined) }
  const audit = { log: jest.fn(async () => undefined) }
  const service = new AdminConfigService(
    repo as unknown as Repository<ConfigVersionEntity>,
    dataSource as unknown as DataSource,
    runtime as unknown as ConfigRuntimeService,
    audit as unknown as AdminAuditService,
  )
  return { service, manager, repo, audit, runtime, dataSource }
}

describe('AdminConfigService', () => {
  it('summarises namespaces with published/draft versions', async () => {
    const { service } = makeService({})
    const list = await service.listNamespaces()
    expect(list).toHaveLength(4)
    const levels = list.find((item) => item.namespace === 'levels')
    expect(levels).toMatchObject({
      name: '关卡',
      publishedVersion: 2,
      versionCount: 2,
    })
    expect(list.find((item) => item.namespace === 'items')?.publishedVersion).toBeNull()
  })

  it('creates a draft from the published payload with the next version', async () => {
    const { service, repo, audit } = makeService({
      published: makeEntity({ status: 'published', version: 1 }),
    })
    const view = await service.createDraft('levels', PRINCIPAL, META)
    expect(repo.save).toHaveBeenCalledWith(
      expect.objectContaining({ version: 2, status: 'draft', createdBy: 1 }),
    )
    expect(audit.log).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'config.draft_create' }),
    )
    expect(view.version).toBe(2)
  })

  it('publishes a valid draft, archives the current version and refreshes runtime', async () => {
    const { service, manager, runtime, audit } = makeService({
      target: makeEntity({ status: 'draft' }),
      published: makeEntity({ id: 1, status: 'published', version: 1 }),
    })
    await service.publish('levels', 2, {}, PRINCIPAL, META)
    expect(manager.query).toHaveBeenCalledWith(
      expect.stringContaining("SET status = 'archived'"),
      ['levels', 2],
    )
    expect(audit.log).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'config.publish' }),
    )
    expect(runtime.refreshNamespace).toHaveBeenCalledWith('levels')
  })

  it('refuses to publish an invalid payload', async () => {
    const { service, manager, runtime } = makeService({
      target: makeEntity({ status: 'draft', payload: [] }),
      published: null,
    })
    await expect(
      service.publish('levels', 2, {}, PRINCIPAL, META),
    ).rejects.toMatchObject({ code: 'CONFIG_INVALID' })
    expect(manager.query).not.toHaveBeenCalledWith(
      expect.stringContaining("SET status = 'archived'"),
      expect.anything(),
    )
    expect(runtime.refreshNamespace).not.toHaveBeenCalled()
  })

  it('rejects edits to non-draft versions', async () => {
    const { service } = makeService({
      target: makeEntity({ status: 'published' }),
      published: null,
    })
    await expect(
      service.updateDraft('levels', 2, { payload: VALID_LEVELS }, PRINCIPAL, META),
    ).rejects.toMatchObject({ code: 'CONFIG_VERSION_NOT_EDITABLE' })
  })

  it('rolls back to an archived version and records rollback_from', async () => {
    const target = makeEntity({
      id: 2,
      version: 2,
      status: 'archived',
      publishedAt: new Date('2026-11-01T00:00:00Z'),
    })
    const { service, repo, runtime, audit } = makeService({
      target,
      published: makeEntity({ id: 3, version: 3, status: 'published' }),
    })
    await service.rollback('levels', 2, {}, PRINCIPAL, META)
    expect(repo.save).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'published', rollbackFrom: 3 }),
    )
    expect(audit.log).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'config.rollback' }),
    )
    expect(runtime.refreshNamespace).toHaveBeenCalledWith('levels')
  })

  it('refuses to roll back a discarded draft that was never published', async () => {
    const { service } = makeService({
      target: makeEntity({ status: 'archived', publishedAt: null }),
      published: null,
    })
    await expect(
      service.rollback('levels', 2, {}, PRINCIPAL, META),
    ).rejects.toMatchObject({ code: 'CONFIG_VERSION_NOT_ROLLBACKABLE' })
  })

  it('tolerates a null note instead of returning 500', async () => {
    const { service } = makeService({
      target: makeEntity({ status: 'draft' }),
      published: null,
    })
    await expect(
      service.publish(
        'levels',
        2,
        { note: null as unknown as string },
        PRINCIPAL,
        META,
      ),
    ).resolves.toMatchObject({ status: 'published' })
  })

  it('rejects unknown namespaces', async () => {
    const { service } = makeService({})
    await expect(service.listVersions('shop')).rejects.toMatchObject({
      code: 'CONFIG_NAMESPACE_NOT_FOUND',
    })
  })
})
