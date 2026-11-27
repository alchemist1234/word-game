import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Not, Repository } from 'typeorm'
import { AdminUserEntity } from './admin-user.entity'
import { AdminPasswordService } from '../auth/admin-password.service'
import { AdminAuditService } from '../audit/admin-audit.service'
import { adminErrors } from '../common/admin-exception'
import { isAdminRole, permissionsForRole } from '../common/admin-permissions'
import type { AdminPermission, AdminRole, AdminPrincipal } from '../common/admin-principal'
import {
  escapeLike,
  normalizeQueryText,
  toPageResult,
  type AdminPageResult,
} from '../common/pagination.dto'
import type { AdminRequestAuditMeta } from '../common/request-meta'
import type {
  AdminUserListQueryDto,
  CreateAdminUserDto,
  UpdateAdminUserDto,
} from './dto/admin-user.dto'

export interface AdminUserView {
  id: number
  username: string
  displayName: string
  role: AdminRole
  status: string
  permissions: AdminPermission[]
  lastLoginAt: Date | null
  passwordChangedAt: Date
  createdAt: Date
}

function isUniqueViolation(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  return (error as { code?: unknown }).code === '23505'
}

function toView(admin: AdminUserEntity): AdminUserView {
  const role: AdminRole = isAdminRole(admin.role) ? admin.role : 'analyst'
  return {
    id: Number(admin.id),
    username: admin.username,
    displayName: admin.displayName,
    role,
    status: admin.status,
    permissions: permissionsForRole(role),
    lastLoginAt: admin.lastLoginAt,
    passwordChangedAt: admin.passwordChangedAt,
    createdAt: admin.createdAt,
  }
}

@Injectable()
export class AdminUserService {
  constructor(
    @InjectRepository(AdminUserEntity)
    private readonly adminRepo: Repository<AdminUserEntity>,
    private readonly passwordService: AdminPasswordService,
    private readonly auditService: AdminAuditService,
  ) {}

  async list(query: AdminUserListQueryDto): Promise<AdminPageResult<AdminUserView>> {
    const page = query.page ?? 1
    const pageSize = query.pageSize ?? 20
    const qb = this.adminRepo.createQueryBuilder('a')
    const q = normalizeQueryText(query.q)
    if (q) {
      qb.andWhere(
        '(a.username ILIKE :q ESCAPE \'!\' OR a.displayName ILIKE :q ESCAPE \'!\')',
        { q: `%${escapeLike(q)}%` },
      )
    }
    if (query.role) qb.andWhere('a.role = :role', { role: query.role })
    if (query.status) qb.andWhere('a.status = :status', { status: query.status })

    const [rows, total] = await qb
      .orderBy('a.createdAt', 'DESC')
      .addOrderBy('a.id', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getManyAndCount()
    return toPageResult(rows.map(toView), total, page, pageSize)
  }

  async create(
    dto: CreateAdminUserDto,
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<AdminUserView> {
    const username = dto.username.trim()
    const displayName = dto.displayName.trim()
    const existing = await this.adminRepo.findOne({ where: { username } })
    if (existing) throw adminErrors.adminUserExists()
    const passwordHash = await this.passwordService.hash(dto.password)
    const entity = this.adminRepo.create({
      username,
      passwordHash,
      role: dto.role,
      status: 'active',
      displayName: displayName.length > 0 ? displayName : username,
    })
    let saved: AdminUserEntity
    try {
      saved = await this.adminRepo.save(entity)
    } catch (error) {
      if (isUniqueViolation(error)) throw adminErrors.adminUserExists()
      throw error
    }
    await this.auditService.log(null, {
      adminId: principal.id,
      actorName: principal.username,
      action: 'admin_user.create',
      targetType: 'admin_user',
      targetId: String(saved.id),
      after: {
        username: saved.username,
        displayName: saved.displayName,
        role: saved.role,
        status: saved.status,
      },
      ip: meta.ip,
      userAgent: meta.userAgent,
    })
    return toView(saved)
  }

  async update(
    id: number,
    dto: UpdateAdminUserDto,
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<AdminUserView> {
    const admin = await this.requireAdmin(id)
    const before = { displayName: admin.displayName, role: admin.role }
    if (dto.displayName !== undefined) admin.displayName = dto.displayName.trim()
    if (dto.role !== undefined && dto.role !== admin.role) {
      if (
        admin.role === 'super_admin' &&
        admin.status === 'active' &&
        !(await this.hasOtherActiveSuperAdmin(admin.id))
      ) {
        throw adminErrors.lastSuperAdmin()
      }
      admin.role = dto.role
    }
    await this.adminRepo.save(admin)
    await this.auditService.log(null, {
      adminId: principal.id,
      actorName: principal.username,
      action: 'admin_user.update',
      targetType: 'admin_user',
      targetId: String(admin.id),
      before,
      after: { displayName: admin.displayName, role: admin.role },
      ip: meta.ip,
      userAgent: meta.userAgent,
    })
    return toView(admin)
  }

  async disable(
    id: number,
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<AdminUserView> {
    const admin = await this.requireAdmin(id)
    if (admin.status === 'disabled') return toView(admin)
    if (admin.role === 'super_admin' && !(await this.hasOtherActiveSuperAdmin(admin.id))) {
      throw adminErrors.lastSuperAdmin()
    }
    admin.status = 'disabled'
    admin.tokenVersion += 1
    await this.adminRepo.save(admin)
    await this.auditService.log(null, {
      adminId: principal.id,
      actorName: principal.username,
      action: 'admin_user.disable',
      targetType: 'admin_user',
      targetId: String(admin.id),
      before: { status: 'active' },
      after: { status: 'disabled' },
      ip: meta.ip,
      userAgent: meta.userAgent,
    })
    return toView(admin)
  }

  async enable(
    id: number,
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<AdminUserView> {
    const admin = await this.requireAdmin(id)
    if (admin.status === 'active') return toView(admin)
    admin.status = 'active'
    await this.adminRepo.save(admin)
    await this.auditService.log(null, {
      adminId: principal.id,
      actorName: principal.username,
      action: 'admin_user.enable',
      targetType: 'admin_user',
      targetId: String(admin.id),
      before: { status: 'disabled' },
      after: { status: 'active' },
      ip: meta.ip,
      userAgent: meta.userAgent,
    })
    return toView(admin)
  }

  async resetPassword(
    id: number,
    newPassword: string,
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<{ ok: true; tokenVersion: number }> {
    const admin = await this.requireAdmin(id)
    admin.passwordHash = await this.passwordService.hash(newPassword)
    admin.passwordChangedAt = new Date()
    admin.tokenVersion += 1
    await this.adminRepo.save(admin)
    await this.auditService.log(null, {
      adminId: principal.id,
      actorName: principal.username,
      action: 'admin_user.reset_password',
      targetType: 'admin_user',
      targetId: String(admin.id),
      note: '管理员重置密码',
      ip: meta.ip,
      userAgent: meta.userAgent,
    })
    return { ok: true, tokenVersion: admin.tokenVersion }
  }

  private async requireAdmin(id: number): Promise<AdminUserEntity> {
    const admin = await this.adminRepo.findOne({ where: { id } })
    if (!admin) throw adminErrors.adminUserNotFound()
    return admin
  }

  /** 是否存在其他启用中的超级管理员（禁用状态不计入） */
  private async hasOtherActiveSuperAdmin(excludeId: number): Promise<boolean> {
    const count = await this.adminRepo.count({
      where: {
        role: 'super_admin',
        status: 'active',
        id: Not(excludeId),
      },
    })
    return count > 0
  }
}
