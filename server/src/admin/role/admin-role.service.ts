import { Injectable, Logger, OnModuleInit } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Repository } from 'typeorm'
import { AdminRoleEntity } from './admin-role.entity'
import { AdminPermissionEntity } from './admin-permission.entity'
import { AdminRolePermissionEntity } from './admin-role-permission.entity'
import { AdminUserRoleEntity } from './admin-user-role.entity'
import { isAdminRole, isPermission, permissionsForRole } from '../common/admin-permissions'
import type { AdminPermission, AdminRole } from '../common/admin-principal'

export interface AdminRoleView {
  id: number
  code: string
  name: string
  description: string | null
  builtin: boolean
  permissions: AdminPermission[]
}

interface RoleSnapshot {
  loadedAt: number
  roles: AdminRoleView[]
  roleByCode: Map<string, AdminRoleView>
  permissionsByRoleCode: Map<string, AdminPermission[]>
  roleCodesByAdmin: Map<number, string[]>
}

/**
 * RBAC 权限解析（技术设计 §14.2）。
 * 全量快照很小（角色/权限/管理员角色），启动时加载，变更后 refresh()。
 * 表未就绪或加载失败时回退到 P0 的静态角色映射，避免整站不可用。
 */
@Injectable()
export class AdminRoleService implements OnModuleInit {
  private readonly logger = new Logger(AdminRoleService.name)
  private snapshot: RoleSnapshot | null = null

  constructor(
    @InjectRepository(AdminRoleEntity)
    private readonly roleRepo: Repository<AdminRoleEntity>,
    @InjectRepository(AdminPermissionEntity)
    private readonly permissionRepo: Repository<AdminPermissionEntity>,
    @InjectRepository(AdminRolePermissionEntity)
    private readonly rolePermissionRepo: Repository<AdminRolePermissionEntity>,
    @InjectRepository(AdminUserRoleEntity)
    private readonly userRoleRepo: Repository<AdminUserRoleEntity>,
  ) {}

  async onModuleInit(): Promise<void> {
    try {
      await this.refresh()
    } catch (error) {
      this.logger.error(
        `admin RBAC snapshot load failed, falling back to legacy roles: ${
          (error as Error).message
        }`,
      )
    }
  }

  async refresh(): Promise<void> {
    const [roles, permissions, rolePermissions, userRoles] = await Promise.all([
      this.roleRepo.find(),
      this.permissionRepo.find(),
      this.rolePermissionRepo.find(),
      this.userRoleRepo.find(),
    ])

    const permissionCodes = new Set(
      permissions.map((permission) => permission.code).filter(isPermission),
    )
    const permissionsByRoleId = new Map<number, AdminPermission[]>()
    for (const link of rolePermissions) {
      if (!permissionCodes.has(link.permissionCode as AdminPermission)) continue
      const roleId = Number(link.roleId)
      const list = permissionsByRoleId.get(roleId) ?? []
      list.push(link.permissionCode as AdminPermission)
      permissionsByRoleId.set(roleId, list)
    }

    const roleViews: AdminRoleView[] = roles
      .map((role) => {
        const id = Number(role.id)
        return {
          id,
          code: role.code,
          name: role.name,
          description: role.description,
          builtin: role.builtin,
          permissions: permissionsByRoleId.get(id) ?? [],
        }
      })
      .sort((a, b) => (a.builtin === b.builtin ? a.id - b.id : a.builtin ? -1 : 1))

    const roleByCode = new Map(roleViews.map((role) => [role.code, role]))
    const roleCodeById = new Map(roleViews.map((role) => [role.id, role.code]))
    const permissionsByRoleCode = new Map<string, AdminPermission[]>(
      roleViews.map((role) => [role.code, role.permissions]),
    )

    const roleCodesByAdmin = new Map<number, string[]>()
    for (const link of userRoles) {
      const code = roleCodeById.get(Number(link.roleId))
      if (!code) continue
      const adminId = Number(link.adminId)
      const list = roleCodesByAdmin.get(adminId) ?? []
      list.push(code)
      roleCodesByAdmin.set(adminId, list)
    }

    this.snapshot = {
      loadedAt: Date.now(),
      roles: roleViews,
      roleByCode,
      permissionsByRoleCode,
      roleCodesByAdmin,
    }
  }

  /** RBAC 角色码；未绑定任何角色时为空数组 */
  roleCodesForAdmin(adminId: number): AdminRole[] {
    const codes = this.snapshot?.roleCodesByAdmin.get(adminId) ?? []
    return codes.filter(isAdminRole)
  }

  /** 权限并集；无 RBAC 绑定时按 legacy role 兜底 */
  permissionsForAdmin(adminId: number, legacyRole: AdminRole): AdminPermission[] {
    const codes = this.roleCodesForAdmin(adminId)
    if (codes.length === 0) return permissionsForRole(legacyRole)
    const granted = new Set<AdminPermission>()
    for (const code of codes) {
      const permissions = this.snapshot?.permissionsByRoleCode.get(code) ?? []
      for (const permission of permissions) granted.add(permission)
    }
    return [...granted]
  }

  listRoles(): AdminRoleView[] {
    return this.snapshot?.roles ?? []
  }

  findRole(code: string): AdminRoleView | null {
    return this.snapshot?.roleByCode.get(code) ?? null
  }
}
