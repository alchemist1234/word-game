import { Injectable } from '@nestjs/common'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource } from 'typeorm'
import { AnnouncementEntity } from '../../announcement/announcement.entity'
import { AdminAuditService } from '../audit/admin-audit.service'
import { adminErrors } from '../common/admin-exception'
import {
  toPageResult,
  type AdminPageResult,
} from '../common/pagination.dto'
import type { AdminPrincipal } from '../common/admin-principal'
import type { AdminRequestAuditMeta } from '../common/request-meta'
import type {
  AdminAnnouncementQueryDto,
  CreateAnnouncementDto,
  UpdateAnnouncementDto,
} from './dto/admin-announcement.dto'

export interface AdminAnnouncementView {
  id: number
  title: string
  body: string
  platforms: string[]
  startAt: Date
  endAt: Date | null
  status: string
  createdByName: string | null
  createdAt: Date
  updatedAt: Date
}

interface AnnouncementRow {
  id: string
  title: string
  body: string
  platforms: string[]
  startAt: Date
  endAt: Date | null
  status: string
  createdByName: string | null
  createdAt: Date
  updatedAt: Date
}

function toView(row: AnnouncementRow): AdminAnnouncementView {
  return {
    id: Number(row.id),
    title: row.title,
    body: row.body,
    platforms: row.platforms ?? [],
    startAt: row.startAt,
    endAt: row.endAt,
    status: row.status,
    createdByName: row.createdByName,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

/** 公告管理（技术设计 §14.5 游戏内公告） */
@Injectable()
export class AdminAnnouncementService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly auditService: AdminAuditService,
  ) {}

  async list(
    query: AdminAnnouncementQueryDto,
  ): Promise<AdminPageResult<AdminAnnouncementView>> {
    const page = query.page ?? 1
    const pageSize = query.pageSize ?? 20
    const params: unknown[] = []
    let where = ''
    if (query.status) {
      params.push(query.status)
      where = `WHERE a.status = $${params.length}`
    }
    const rows = await this.dataSource.query<AnnouncementRow[]>(
      `SELECT a.id, a.title, a.body, a.platforms,
              a.start_at AS "startAt", a.end_at AS "endAt", a.status,
              c.username AS "createdByName",
              a.created_at AS "createdAt", a.updated_at AS "updatedAt"
       FROM announcements a
       LEFT JOIN admin_users c ON c.id = a.created_by
       ${where}
       ORDER BY a.created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, pageSize, (page - 1) * pageSize],
    )
    const totalRows = await this.dataSource.query<Array<{ total: string | number }>>(
      `SELECT COUNT(*)::int AS total FROM announcements a ${where}`,
      params,
    )
    return toPageResult(
      rows.map(toView),
      Number(totalRows[0]?.total ?? 0),
      page,
      pageSize,
    )
  }

  async create(
    dto: CreateAnnouncementDto,
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<AdminAnnouncementView> {
    const repo = this.dataSource.getRepository(AnnouncementEntity)
    const saved = await repo.save(
      repo.create({
        title: dto.title.trim(),
        body: dto.body.trim(),
        platforms: dto.platforms ?? [],
        startAt: dto.startAt ? new Date(dto.startAt) : new Date(),
        endAt: dto.endAt ? new Date(dto.endAt) : null,
        status: 'draft',
        createdBy: principal.id,
      }),
    )
    await this.auditService.log(null, {
      adminId: principal.id,
      actorName: principal.username,
      action: 'announcement.create',
      targetType: 'announcement',
      targetId: String(saved.id),
      after: { title: saved.title, platforms: saved.platforms, status: saved.status },
      ip: meta.ip,
      userAgent: meta.userAgent,
    })
    return this.detail(Number(saved.id))
  }

  async update(
    id: number,
    dto: UpdateAnnouncementDto,
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<AdminAnnouncementView> {
    const repo = this.dataSource.getRepository(AnnouncementEntity)
    const announcement = await repo.findOne({ where: { id } })
    if (!announcement) throw adminErrors.announcementNotFound()
    if (announcement.status !== 'draft') throw adminErrors.announcementNotEditable()
    const before = {
      title: announcement.title,
      platforms: announcement.platforms,
      startAt: announcement.startAt,
      endAt: announcement.endAt,
    }
    if (dto.title !== undefined) announcement.title = dto.title.trim()
    if (dto.body !== undefined) announcement.body = dto.body.trim()
    if (dto.platforms !== undefined) announcement.platforms = dto.platforms
    if (dto.startAt !== undefined) announcement.startAt = new Date(dto.startAt)
    if (dto.endAt !== undefined) {
      announcement.endAt = dto.endAt ? new Date(dto.endAt) : null
    }
    await repo.save(announcement)
    await this.auditService.log(null, {
      adminId: principal.id,
      actorName: principal.username,
      action: 'announcement.update',
      targetType: 'announcement',
      targetId: String(id),
      before,
      after: {
        title: announcement.title,
        platforms: announcement.platforms,
        startAt: announcement.startAt,
        endAt: announcement.endAt,
      },
      ip: meta.ip,
      userAgent: meta.userAgent,
    })
    return this.detail(id)
  }

  async publish(
    id: number,
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<AdminAnnouncementView> {
    const repo = this.dataSource.getRepository(AnnouncementEntity)
    const announcement = await repo.findOne({ where: { id } })
    if (!announcement) throw adminErrors.announcementNotFound()
    if (announcement.status !== 'published') {
      if (announcement.status === 'archived') {
        throw adminErrors.announcementNotEditable()
      }
      announcement.status = 'published'
      await repo.save(announcement)
      await this.auditService.log(null, {
        adminId: principal.id,
        actorName: principal.username,
        action: 'announcement.publish',
        targetType: 'announcement',
        targetId: String(id),
        before: { status: 'draft' },
        after: { status: 'published' },
        ip: meta.ip,
        userAgent: meta.userAgent,
      })
    }
    return this.detail(id)
  }

  async archive(
    id: number,
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<AdminAnnouncementView> {
    const repo = this.dataSource.getRepository(AnnouncementEntity)
    const announcement = await repo.findOne({ where: { id } })
    if (!announcement) throw adminErrors.announcementNotFound()
    if (announcement.status !== 'archived') {
      const before = { status: announcement.status }
      announcement.status = 'archived'
      await repo.save(announcement)
      await this.auditService.log(null, {
        adminId: principal.id,
        actorName: principal.username,
        action: 'announcement.archive',
        targetType: 'announcement',
        targetId: String(id),
        before,
        after: { status: 'archived' },
        ip: meta.ip,
        userAgent: meta.userAgent,
      })
    }
    return this.detail(id)
  }

  private async detail(id: number): Promise<AdminAnnouncementView> {
    const rows = await this.dataSource.query<AnnouncementRow[]>(
      `SELECT a.id, a.title, a.body, a.platforms,
              a.start_at AS "startAt", a.end_at AS "endAt", a.status,
              c.username AS "createdByName",
              a.created_at AS "createdAt", a.updated_at AS "updatedAt"
       FROM announcements a
       LEFT JOIN admin_users c ON c.id = a.created_by
       WHERE a.id = $1`,
      [id],
    )
    const row = rows[0]
    if (!row) throw adminErrors.announcementNotFound()
    return toView(row)
  }
}
