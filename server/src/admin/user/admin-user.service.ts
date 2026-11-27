import { Injectable } from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import { DataSource, EntityManager, Repository } from 'typeorm'
import { AdminUserEntity } from './admin-user.entity'
import { AdminPasswordService } from '../auth/admin-password.service'
import { AdminAuditService } from '../audit/admin-audit.service'
import { AdminRoleService } from '../role/admin-role.service'
import { adminErrors } from '../common/admin-exception'
import { isAdminRole } from '../common/admin-permissions'
import type {
  AdminPermission,
  AdminRole,
  AdminPrincipal,
} from '../common/admin-principal'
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

/** 事务级咨询锁：串行化角色/状态变更，避免「最后一个超级管理员」并发竞态 */
const ADMIN_ROLE_LOCK_KEY = 78011001

function isUniqueViolation(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  return (error as { code?: unknown }).code === '23505'
}

@Injectable()
export class AdminUserService {
  constructor(
    @InjectRepository(AdminUserEntity)
    private readonly adminRepo: Repository<AdminUserEntity>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly passwordService: AdminPasswordService,
    private readonly auditService: AdminAuditService,
    private readonly roleService: AdminRoleService,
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
    return toPageResult(rows.map((row) => this.toView(row)), total, page, pageSize)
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
    let saved: AdminUserEntity
    try {
      saved = await this.dataSource.transaction(async (manager) => {
        const repo = manager.getRepository(AdminUserEntity)
        const created = await repo.save(
          repo.create({
            username,
            passwordHash,
            role: dto.role,
            status: 'active',
            displayName: displayName.length > 0 ? displayName : username,
          }),
        )
        await this.assignRole(manager, Number(created.id), dto.role, null)
        await this.auditService.log(manager, {
          adminId: principal.id,
          actorName: principal.username,
          action: 'admin_user.create',
          targetType: 'admin_user',
          targetId: String(created.id),
          after: {
            username: created.username,
            displayName: created.displayName,
            role: created.role,
            status: created.status,
          },
          ip: meta.ip,
          userAgent: meta.userAgent,
        })
        return created
      })
    } catch (error) {
      if (isUniqueViolation(error)) throw adminErrors.adminUserExists()
      throw error
    }
    await this.roleService.refresh()
    return this.toView(saved)
  }

  async update(
    id: number,
    dto: UpdateAdminUserDto,
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<AdminUserView> {
    if (dto.displayName === undefined && dto.role === undefined) {
      return this.toView(await this.requireAdmin(id))
    }
    const { admin, roleChanged } = await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(AdminUserEntity)
      const admin = await repo.findOne({ where: { id } })
      if (!admin) throw adminErrors.adminUserNotFound()
      const before = { displayName: admin.displayName, role: admin.role }
      let changed = false

      if (dto.displayName !== undefined) {
        const displayName = dto.displayName.trim()
        if (displayName.length === 0) {
          throw adminErrors.invalidInput('显示名不能为空')
        }
        if (displayName !== admin.displayName) {
          admin.displayName = displayName
          changed = true
        }
      }
      if (dto.role !== undefined && dto.role !== admin.role) {
        if (Number(admin.id) === principal.id) {
          throw adminErrors.invalidInput('不能修改自己的角色')
        }
        if (admin.role === 'super_admin' && admin.status === 'active') {
          await this.lockRoleChanges(manager)
          if (!(await this.hasOtherActiveSuperAdmin(manager, Number(admin.id)))) {
            throw adminErrors.lastSuperAdmin()
          }
        }
        admin.role = dto.role
        changed = true
      }
      if (!changed) return { admin, roleChanged: false }

      await repo.save(admin)
      if (dto.role !== undefined && before.role !== admin.role) {
        await this.assignRole(manager, Number(admin.id), admin.role, before.role)
      }
      await this.auditService.log(manager, {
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
      return { admin, roleChanged: before.role !== admin.role }
    })
    if (roleChanged) await this.roleService.refresh()
    return this.toView(admin)
  }

  async disable(
    id: number,
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<AdminUserView> {
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(AdminUserEntity)
      const admin = await repo.findOne({ where: { id } })
      if (!admin) throw adminErrors.adminUserNotFound()
      if (admin.status === 'disabled') return this.toView(admin)
      if (Number(admin.id) === principal.id) {
        throw adminErrors.invalidInput('不能禁用当前登录的管理员')
      }
      if (admin.role === 'super_admin') {
        await this.lockRoleChanges(manager)
        if (!(await this.hasOtherActiveSuperAdmin(manager, Number(admin.id)))) {
          throw adminErrors.lastSuperAdmin()
        }
      }
      admin.status = 'disabled'
      admin.tokenVersion += 1
      await repo.save(admin)
      await this.auditService.log(manager, {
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
      return this.toView(admin)
    })
  }

  async enable(
    id: number,
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<AdminUserView> {
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(AdminUserEntity)
      const admin = await repo.findOne({ where: { id } })
      if (!admin) throw adminErrors.adminUserNotFound()
      if (admin.status === 'active') return this.toView(admin)
      admin.status = 'active'
      await repo.save(admin)
      await this.auditService.log(manager, {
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
      return this.toView(admin)
    })
  }

  async resetPassword(
    id: number,
    newPassword: string,
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<{ ok: true; tokenVersion: number }> {
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(AdminUserEntity)
      const admin = await repo.findOne({ where: { id } })
      if (!admin) throw adminErrors.adminUserNotFound()
      admin.passwordHash = await this.passwordService.hash(newPassword)
      admin.passwordChangedAt = new Date()
      admin.tokenVersion += 1
      await repo.save(admin)
      await this.auditService.log(manager, {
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
    })
  }

  private toView(admin: AdminUserEntity): AdminUserView {
    const role: AdminRole = isAdminRole(admin.role) ? admin.role : 'analyst'
    return {
      id: Number(admin.id),
      username: admin.username,
      displayName: admin.displayName,
      role,
      status: admin.status,
      permissions: this.roleService.permissionsForAdmin(Number(admin.id), role),
      lastLoginAt: admin.lastLoginAt,
      passwordChangedAt: admin.passwordChangedAt,
      createdAt: admin.createdAt,
    }
  }

  /**
   * 双写：admin_users.role（兼容）+ admin_user_roles（RBAC 真源）。
   * 只替换「legacy 旧角色 + 目标角色」的绑定，保留其它 RBAC 授予的多角色；
   * 角色不存在时直接报错，避免静默清空绑定。
   */
  private async assignRole(
    manager: EntityManager,
    adminId: number,
    roleCode: string,
    previousRoleCode: string | null,
  ): Promise<void> {
    const rows = await manager.query<Array<{ id: string | number }>>(
      'SELECT id FROM admin_roles WHERE code = $1',
      [roleCode],
    )
    if (rows.length === 0) {
      throw adminErrors.invalidInput(`未知角色：${roleCode}`)
    }
    const roleId = Number(rows[0].id)
    if (previousRoleCode) {
      await manager.query(
        `DELETE FROM admin_user_roles
         WHERE admin_id = $1
           AND role_id IN (
             SELECT id FROM admin_roles WHERE code IN ($2, $3)
           )`,
        [adminId, previousRoleCode, roleCode],
      )
    } else {
      await manager.query(
        'DELETE FROM admin_user_roles WHERE admin_id = $1 AND role_id = $2',
        [adminId, roleId],
      )
    }
    await manager.query(
      `INSERT INTO admin_user_roles (admin_id, role_id)
       VALUES ($1, $2)
       ON CONFLICT DO NOTHING`,
      [adminId, roleId],
    )
  }

  private async requireAdmin(id: number): Promise<AdminUserEntity> {
    const admin = await this.adminRepo.findOne({ where: { id } })
    if (!admin) throw adminErrors.adminUserNotFound()
    return admin
  }

  private async lockRoleChanges(manager: EntityManager): Promise<void> {
    await manager.query('SELECT pg_advisory_xact_lock($1::bigint)', [
      ADMIN_ROLE_LOCK_KEY,
    ])
  }

  /** 与 lockRoleChanges 配合：锁内计数，避免并发下线最后两个超级管理员 */
  private async hasOtherActiveSuperAdmin(
    manager: EntityManager,
    excludeId: number,
  ): Promise<boolean> {
    const rows = await manager.query<Array<{ count: string | number }>>(
      `SELECT COUNT(*)::int AS count FROM admin_users
       WHERE role = 'super_admin' AND status = 'active' AND id <> $1`,
      [excludeId],
    )
    const value = rows[0]?.count
    const count = typeof value === 'number' ? value : Number.parseInt(value ?? '0', 10)
    return Number.isFinite(count) && count > 0
  }
}
