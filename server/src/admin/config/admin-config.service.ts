import { Injectable } from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import { DataSource, EntityManager, Repository } from 'typeorm'
import { ConfigVersionEntity } from '../../config/config-version.entity'
import { ConfigRuntimeService } from '../../config/config-runtime.service'
import {
  CONFIG_NAMESPACE_META,
  CONFIG_NAMESPACES,
  configChecksum,
  isConfigNamespace,
  validateConfigPayload,
  type ConfigNamespace,
  type ConfigPayload,
} from '../../config/config.namespaces'
import { AdminAuditService } from '../audit/admin-audit.service'
import { adminErrors } from '../common/admin-exception'
import type { AdminPrincipal } from '../common/admin-principal'
import type { AdminRequestAuditMeta } from '../common/request-meta'
import type { ConfigNoteDto, UpdateConfigDraftDto } from './dto/admin-config.dto'

const VERSION_LIMIT = 200

export interface ConfigVersionView {
  id: number
  namespace: ConfigNamespace
  version: number
  status: string
  checksum: string
  payloadSize: number
  createdBy: number | null
  createdByName: string | null
  createdAt: Date
  publishedBy: number | null
  publishedByName: string | null
  publishedAt: Date | null
  effectiveAt: Date | null
  rollbackFrom: number | null
  note: string | null
}

export interface ConfigVersionDetail extends ConfigVersionView {
  payload: ConfigPayload
}

export interface ConfigNamespaceSummary {
  namespace: ConfigNamespace
  name: string
  description: string
  publishedVersion: number | null
  publishedAt: Date | null
  draftVersion: number | null
  latestVersion: number | null
  versionCount: number
}

interface VersionRow {
  id: string | number
  namespace: string
  version: number
  status: string
  checksum: string
  payloadSize: string | number | null
  createdBy: string | number | null
  createdByName: string | null
  createdAt: Date
  publishedBy: string | number | null
  publishedByName: string | null
  publishedAt: Date | null
  effectiveAt: Date | null
  rollbackFrom: string | number | null
  note: string | null
}

interface SummaryRow {
  namespace: string
  latestVersion: number | null
  draftVersion: number | null
  publishedVersion: number | null
  versionCount: string | number
}

function toNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null
  const parsed = typeof value === 'number' ? value : Number.parseInt(String(value), 10)
  return Number.isFinite(parsed) ? parsed : null
}

function toView(row: VersionRow): ConfigVersionView {
  return {
    id: Number(row.id),
    namespace: row.namespace as ConfigNamespace,
    version: row.version,
    status: row.status,
    checksum: row.checksum,
    payloadSize: toNumber(row.payloadSize) ?? 0,
    createdBy: toNumber(row.createdBy),
    createdByName: row.createdByName,
    createdAt: row.createdAt,
    publishedBy: toNumber(row.publishedBy),
    publishedByName: row.publishedByName,
    publishedAt: row.publishedAt,
    effectiveAt: row.effectiveAt,
    rollbackFrom: toNumber(row.rollbackFrom),
    note: row.note,
  }
}

/** 配置中心：草稿 → 校验 → 发布 → 回滚（技术设计 §15.2） */
@Injectable()
export class AdminConfigService {
  constructor(
    @InjectRepository(ConfigVersionEntity)
    private readonly repo: Repository<ConfigVersionEntity>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly runtime: ConfigRuntimeService,
    private readonly auditService: AdminAuditService,
  ) {}

  async listNamespaces(): Promise<ConfigNamespaceSummary[]> {
    const rows = await this.dataSource.query<SummaryRow[]>(
      `SELECT namespace,
              MAX(version) AS "latestVersion",
              MAX(version) FILTER (WHERE status = 'draft') AS "draftVersion",
              MAX(version) FILTER (WHERE status = 'published') AS "publishedVersion",
              COUNT(*)::int AS "versionCount"
       FROM config_versions
       GROUP BY namespace`,
    )
    const summaryByNamespace = new Map(rows.map((row) => [row.namespace, row]))
    const publishedRows = await this.dataSource.query<
      Array<{ namespace: string; publishedAt: Date | null }>
    >(
      `SELECT namespace, published_at AS "publishedAt"
       FROM config_versions WHERE status = 'published'`,
    )
    const publishedAtByNamespace = new Map(
      publishedRows.map((row) => [row.namespace, row.publishedAt]),
    )

    return CONFIG_NAMESPACES.map((namespace) => {
      const meta = CONFIG_NAMESPACE_META[namespace]
      const summary = summaryByNamespace.get(namespace)
      return {
        namespace,
        name: meta.name,
        description: meta.description,
        publishedVersion: toNumber(summary?.publishedVersion),
        publishedAt: publishedAtByNamespace.get(namespace) ?? null,
        draftVersion: toNumber(summary?.draftVersion),
        latestVersion: toNumber(summary?.latestVersion),
        versionCount: toNumber(summary?.versionCount) ?? 0,
      }
    })
  }

  async listVersions(namespace: string): Promise<ConfigVersionView[]> {
    const ns = this.requireNamespace(namespace)
    const rows = await this.dataSource.query<VersionRow[]>(
      `SELECT v.id, v.namespace, v.version, v.status, v.checksum,
              octet_length(v.payload::text) AS "payloadSize",
              v.created_by AS "createdBy", cu.username AS "createdByName",
              v.created_at AS "createdAt",
              v.published_by AS "publishedBy", pu.username AS "publishedByName",
              v.published_at AS "publishedAt", v.effective_at AS "effectiveAt",
              v.rollback_from AS "rollbackFrom", v.note
       FROM config_versions v
       LEFT JOIN admin_users cu ON cu.id = v.created_by
       LEFT JOIN admin_users pu ON pu.id = v.published_by
       WHERE v.namespace = $1
       ORDER BY v.version DESC
       LIMIT $2`,
      [ns, VERSION_LIMIT],
    )
    return rows.map(toView)
  }

  async getVersion(
    namespace: string,
    version: number,
  ): Promise<ConfigVersionDetail> {
    const ns = this.requireNamespace(namespace)
    const row = await this.dataSource.query<
      Array<VersionRow & { payload: ConfigPayload }>
    >(
      `SELECT v.id, v.namespace, v.version, v.status, v.checksum,
              octet_length(v.payload::text) AS "payloadSize",
              v.created_by AS "createdBy", cu.username AS "createdByName",
              v.created_at AS "createdAt",
              v.published_by AS "publishedBy", pu.username AS "publishedByName",
              v.published_at AS "publishedAt", v.effective_at AS "effectiveAt",
              v.rollback_from AS "rollbackFrom", v.note, v.payload
       FROM config_versions v
       LEFT JOIN admin_users cu ON cu.id = v.created_by
       LEFT JOIN admin_users pu ON pu.id = v.published_by
       WHERE v.namespace = $1 AND v.version = $2`,
      [ns, version],
    )
    const found = row[0]
    if (!found) throw adminErrors.configVersionNotFound(ns, version)
    return { ...toView(found), payload: found.payload }
  }

  async createDraft(
    namespace: string,
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<ConfigVersionView> {
    const ns = this.requireNamespace(namespace)
    const saved = await this.dataSource.transaction(async (manager) => {
      await this.lockNamespace(manager, ns)
      const published = await manager.getRepository(ConfigVersionEntity).findOne({
        where: { namespace: ns, status: 'published' },
      })
      const payload = published?.payload ?? CONFIG_NAMESPACE_META[ns].defaultPayload()
      const version = await this.nextVersion(manager, ns)
      const repo = manager.getRepository(ConfigVersionEntity)
      const entity = repo.create({
        namespace: ns,
        version,
        status: 'draft',
        payload,
        checksum: configChecksum(payload),
        createdBy: principal.id,
      })
      const created = await repo.save(entity)
      await this.auditService.log(manager, {
        adminId: principal.id,
        actorName: principal.username,
        action: 'config.draft_create',
        targetType: 'config',
        targetId: `${ns}@${version}`,
        after: { namespace: ns, version, checksum: created.checksum },
        ip: meta.ip,
        userAgent: meta.userAgent,
      })
      return created
    })
    return this.loadView(saved.id)
  }

  async updateDraft(
    namespace: string,
    version: number,
    dto: UpdateConfigDraftDto,
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<ConfigVersionView> {
    const ns = this.requireNamespace(namespace)
    const payload = this.requirePayload(dto.payload)
    await this.dataSource.transaction(async (manager) => {
      await this.lockNamespace(manager, ns)
      const repo = manager.getRepository(ConfigVersionEntity)
      const row = await this.lockVersion(manager, ns, version)
      if (row.status !== 'draft') throw adminErrors.configVersionNotEditable()
      const beforeChecksum = row.checksum
      row.payload = payload
      row.checksum = configChecksum(payload)
      // DTO 的 @IsOptional 允许 null，这里用可选链避免 500
      if (dto.note !== undefined) row.note = dto.note?.trim() || null
      await repo.save(row)
      await this.auditService.log(manager, {
        adminId: principal.id,
        actorName: principal.username,
        action: 'config.draft_update',
        targetType: 'config',
        targetId: `${ns}@${version}`,
        before: { checksum: beforeChecksum },
        after: { checksum: row.checksum },
        ip: meta.ip,
        userAgent: meta.userAgent,
      })
    })
    return this.loadView((await this.findByVersion(ns, version)).id)
  }

  async validateVersion(
    namespace: string,
    version: number,
  ): Promise<{ ok: boolean; errors: string[] }> {
    const ns = this.requireNamespace(namespace)
    const row = await this.findByVersion(ns, version)
    const errors = validateConfigPayload(ns, row.payload)
    return { ok: errors.length === 0, errors }
  }

  async publish(
    namespace: string,
    version: number,
    dto: ConfigNoteDto,
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<ConfigVersionView> {
    const ns = this.requireNamespace(namespace)
    const published = await this.dataSource.transaction(async (manager) => {
      await this.lockNamespace(manager, ns)
      const target = await this.lockVersion(manager, ns, version)
      if (target.status === 'published') return target
      if (target.status !== 'draft') {
        throw adminErrors.configVersionNotPublishable()
      }
      this.assertValid(ns, target.payload)
      await this.archiveCurrentPublished(manager, ns, target.id)
      target.status = 'published'
      target.publishedAt = new Date()
      target.publishedBy = principal.id
      target.effectiveAt = new Date()
      if (dto.note !== undefined) target.note = dto.note?.trim() || null
      const saved = await manager.getRepository(ConfigVersionEntity).save(target)
      await this.auditService.log(manager, {
        adminId: principal.id,
        actorName: principal.username,
        action: 'config.publish',
        targetType: 'config',
        targetId: `${ns}@${version}`,
        before: { status: 'draft' },
        after: { status: 'published', checksum: saved.checksum, version },
        ip: meta.ip,
        userAgent: meta.userAgent,
      })
      return saved
    })
    await this.runtime.refreshNamespace(ns)
    return this.loadView(published.id)
  }

  async rollback(
    namespace: string,
    version: number,
    dto: ConfigNoteDto,
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<ConfigVersionView> {
    const ns = this.requireNamespace(namespace)
    const restored = await this.dataSource.transaction(async (manager) => {
      await this.lockNamespace(manager, ns)
      const target = await this.lockVersion(manager, ns, version)
      if (target.status === 'published') return target
      // 只允许回滚到历史上真正发布过的版本；丢弃的草稿也处于 archived
      if (target.status !== 'archived' || target.publishedAt === null) {
        throw adminErrors.configVersionNotRollbackable()
      }
      this.assertValid(ns, target.payload)
      const current = await manager.getRepository(ConfigVersionEntity).findOne({
        where: { namespace: ns, status: 'published' },
      })
      await this.archiveCurrentPublished(manager, ns, target.id)
      target.status = 'published'
      target.publishedAt = new Date()
      target.publishedBy = principal.id
      target.effectiveAt = new Date()
      target.rollbackFrom = current?.version ?? null
      if (dto.note !== undefined) target.note = dto.note?.trim() || null
      const saved = await manager.getRepository(ConfigVersionEntity).save(target)
      await this.auditService.log(manager, {
        adminId: principal.id,
        actorName: principal.username,
        action: 'config.rollback',
        targetType: 'config',
        targetId: `${ns}@${version}`,
        before: { publishedVersion: current?.version ?? null },
        after: { publishedVersion: version, rollbackFrom: current?.version ?? null },
        note: dto.note ?? null,
        ip: meta.ip,
        userAgent: meta.userAgent,
      })
      return saved
    })
    await this.runtime.refreshNamespace(ns)
    return this.loadView(restored.id)
  }

  async archiveDraft(
    namespace: string,
    version: number,
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<ConfigVersionView> {
    const ns = this.requireNamespace(namespace)
    await this.dataSource.transaction(async (manager) => {
      await this.lockNamespace(manager, ns)
      const target = await this.lockVersion(manager, ns, version)
      if (target.status !== 'draft') throw adminErrors.configVersionNotEditable()
      target.status = 'archived'
      await manager.getRepository(ConfigVersionEntity).save(target)
      await this.auditService.log(manager, {
        adminId: principal.id,
        actorName: principal.username,
        action: 'config.archive',
        targetType: 'config',
        targetId: `${ns}@${version}`,
        before: { status: 'draft' },
        after: { status: 'archived' },
        ip: meta.ip,
        userAgent: meta.userAgent,
      })
    })
    return this.loadView((await this.findByVersion(ns, version)).id)
  }

  private requireNamespace(namespace: string): ConfigNamespace {
    if (!isConfigNamespace(namespace)) {
      throw adminErrors.configNamespaceNotFound(namespace)
    }
    return namespace
  }

  private requirePayload(value: unknown): ConfigPayload {
    if (typeof value !== 'object' || value === null) {
      throw adminErrors.invalidInput('payload 必须是 JSON 对象或数组')
    }
    return value as ConfigPayload
  }

  private assertValid(namespace: ConfigNamespace, payload: ConfigPayload): void {
    const errors = validateConfigPayload(namespace, payload)
    if (errors.length > 0) throw adminErrors.configInvalid(errors[0])
  }

  private async loadView(id: number): Promise<ConfigVersionView> {
    const rows = await this.dataSource.query<VersionRow[]>(
      `SELECT v.id, v.namespace, v.version, v.status, v.checksum,
              octet_length(v.payload::text) AS "payloadSize",
              v.created_by AS "createdBy", cu.username AS "createdByName",
              v.created_at AS "createdAt",
              v.published_by AS "publishedBy", pu.username AS "publishedByName",
              v.published_at AS "publishedAt", v.effective_at AS "effectiveAt",
              v.rollback_from AS "rollbackFrom", v.note
       FROM config_versions v
       LEFT JOIN admin_users cu ON cu.id = v.created_by
       LEFT JOIN admin_users pu ON pu.id = v.published_by
       WHERE v.id = $1`,
      [id],
    )
    const found = rows[0]
    if (!found) throw adminErrors.configVersionNotFound('?', 0)
    return toView(found)
  }

  private async findByVersion(
    namespace: ConfigNamespace,
    version: number,
  ): Promise<ConfigVersionEntity> {
    const row = await this.repo.findOne({ where: { namespace, version } })
    if (!row) throw adminErrors.configVersionNotFound(namespace, version)
    return row
  }

  private async lockVersion(
    manager: EntityManager,
    namespace: ConfigNamespace,
    version: number,
  ): Promise<ConfigVersionEntity> {
    const row = await manager
      .getRepository(ConfigVersionEntity)
      .createQueryBuilder('v')
      .setLock('pessimistic_write')
      .where('v.namespace = :namespace AND v.version = :version', {
        namespace,
        version,
      })
      .getOne()
    if (!row) throw adminErrors.configVersionNotFound(namespace, version)
    return row
  }

  private async lockNamespace(
    manager: EntityManager,
    namespace: ConfigNamespace,
  ): Promise<void> {
    // 串行化同命名空间的版本号分配与发布，避免并发产生重复版本
    await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [namespace])
  }

  private async nextVersion(
    manager: EntityManager,
    namespace: ConfigNamespace,
  ): Promise<number> {
    const rows = await manager.query<Array<{ max: number | null }>>(
      'SELECT MAX(version)::int AS max FROM config_versions WHERE namespace = $1',
      [namespace],
    )
    return (toNumber(rows[0]?.max) ?? 0) + 1
  }

  private async archiveCurrentPublished(
    manager: EntityManager,
    namespace: ConfigNamespace,
    exceptId: number,
  ): Promise<void> {
    await manager.query(
      `UPDATE config_versions SET status = 'archived'
       WHERE namespace = $1 AND status = 'published' AND id <> $2`,
      [namespace, exceptId],
    )
  }
}
