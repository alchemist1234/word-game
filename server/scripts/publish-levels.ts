import 'reflect-metadata'
import { AppDataSource } from '../src/database/data-source'
import { ConfigVersionEntity } from '../src/config/config-version.entity'
import { ConfigRuntimeService } from '../src/config/config-runtime.service'
import { configChecksum, validateConfigPayload } from '../src/config/config.namespaces'
import { AdminAuditEntity } from '../src/admin/audit/admin-audit.entity'
import { AdminAuditService } from '../src/admin/audit/admin-audit.service'
import { AdminConfigService } from '../src/admin/config/admin-config.service'
import type { AdminPrincipal } from '../src/admin/common/admin-principal'
import type { AdminRequestAuditMeta } from '../src/admin/common/request-meta'
import levelsConfig from '../src/level/levels.json'

/**
 * 直接发布当前 levels.json 到配置中心（运维兜底）。
 *
 * 走 AdminConfigService 的 createDraft / updateDraft / publish，
 * 保留版本、checksum、校验和审计；发布人记为 system。
 */
async function main(): Promise<void> {
  const payload = levelsConfig
  const errors = validateConfigPayload('levels', payload)
  if (errors.length > 0) {
    throw new Error(`levels 配置校验失败：${errors.join('；')}`)
  }
  const checksum = configChecksum(payload)

  await AppDataSource.initialize()
  try {
    const versionRepo = AppDataSource.getRepository(ConfigVersionEntity)
    const published = await versionRepo.findOne({
      where: { namespace: 'levels', status: 'published' },
    })
    if (published && configChecksum(published.payload) === checksum) {
      console.log(`levels@${published.version} 已是当前内容，无需发布`)
      return
    }

    const runtime = new ConfigRuntimeService(versionRepo)
    const audit = new AdminAuditService(
      AppDataSource.getRepository(AdminAuditEntity),
      AppDataSource,
    )
    const service = new AdminConfigService(versionRepo, AppDataSource, runtime, audit)
    const principal: AdminPrincipal = {
      id: 0,
      username: 'system',
      displayName: '系统发布',
      role: 'super_admin',
      roleCodes: ['super_admin'],
      permissions: [],
      mfaEnabled: false,
    }
    const meta: AdminRequestAuditMeta = {
      ip: '127.0.0.1',
      userAgent: 'cindy-publish-levels',
    }

    const draft = await service.createDraft('levels', principal, meta)
    await service.updateDraft(
      'levels',
      draft.version,
      {
        payload,
        note: 'P1 课程/主题/连败保护/星级权威',
      },
      principal,
      meta,
    )
    const publishedView = await service.publish(
      'levels',
      draft.version,
      { note: 'P1 发布（system）' },
      principal,
      meta,
    )
    console.log(
      `已发布 levels@${publishedView.version} checksum=${publishedView.checksum}`,
    )
  } finally {
    await AppDataSource.destroy()
  }
}

main().catch((error: unknown) => {
  console.error(`发布 levels 失败：${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
})
