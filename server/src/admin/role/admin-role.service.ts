import { Injectable, Logger, OnModuleInit } from '@nestjs/common'
import { Interval } from '@nestjs/schedule'
import { InjectRepository } from '@nestjs/typeorm'
import { Repository } from 'typeorm'
import { AdminRoleEntity } from './admin-role.entity'
import { AdminPermissionEntity } from './admin-permission.entity'
import { AdminRolePermissionEntity } from './admin-role-permission.entity'
import { AdminUserRoleEntity } from './admin-user-role.entity'
import {
  isAdminRole,
  isPermission,
  permissionsForRole,
} from '../common/admin-permissions'
import {
  ADMIN_PERMISSIONS,
  type AdminPermission,
  type AdminRole,
} from '../common/admin-principal'

export interface AdminRoleView {
  id: number
  code: string
  name: string
  description: string | null
  builtin: boolean
  permissions: AdminPermission[]
}

interface RoleSnapshot {
  roles: AdminRoleView[]
  roleByCode: Map<string, AdminRoleView>
  permissionsByRoleCode: Map<string, AdminPermission[]>
  roleCodesByAdmin: Map<number, string[]>
}

/** 快照缺省重载间隔：多实例最终一致（≤60s） */
const SNAPSHOT_RELOAD_INTERVAL_MS = 60_000

/**
 * RBAC 权限解析（技术设计 §14.2）。
 * 全量快照很小（角色/权限/管理员角色），启动时加载并每分钟重载。
 * 表未就绪或加载失败时回退到 P0 的静态角色映射，避免整站不可用。
 */
@Injectable()
export class AdminRoleService implements OnModuleInit {
  private readonly logger = new Logger(AdminRoleService.name)
  private snapshot: RoleSnapshot | null = null
  private readonly warnedUnknownCodes = new Set<string>()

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
    await this.refresh()
  }

  /** 周期性重载，保证多实例下权限变更在 1 分钟内收敛 */
  @Interval(SNAPSHOT_RELOAD_INTERVAL_MS)
  async refreshSnapshot(): Promise<void> {
    await this.refresh()
  }

  /** 重载快照；失败保留旧快照并返回 false（不向上抛，避免业务写成功却 500） */
  async refresh(): Promise<boolean> {
    try {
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
        .sort((a, b) => {
          if (a.builtin !== b.builtin) return a.builtin ? -1 : 1
          return a.id - b.id
        })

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
        roles: roleViews,
        roleByCode,
        permissionsByRoleCode,
        roleCodesByAdmin,
      }
      return true
    } catch (error) {
      this.logger.error(
        `admin RBAC snapshot load failed, keeping previous snapshot: ${
          (error as Error).message
        }`,
      )
      return false
    }
  }

  /** RBAC 角色码；未绑定任何角色时为空数组 */
  roleCodesForAdmin(adminId: number): AdminRole[] {
    return this.rawRoleCodes(adminId).filter(isAdminRole)
  }

  /**
   * 权限并集：
   * - 快照不可用 → legacy 角色降级
   * - 无任何绑定（未回填）→ legacy 角色降级
   * - 有绑定但都无法识别 → 拒绝（fail-closed），并告警
   * - 含 super_admin → 目录全量（新权限点自动生效）
   */
  permissionsForAdmin(adminId: number, legacyRole: AdminRole): AdminPermission[] {
    const snapshot = this.snapshot
    if (!snapshot) return permissionsForRole(legacyRole)

    const rawCodes = this.rawRoleCodes(adminId)
    if (rawCodes.length === 0) return permissionsForRole(legacyRole)
    if (rawCodes.includes('super_admin')) return [...ADMIN_PERMISSIONS]

    const knownCodes = rawCodes.filter(isAdminRole)
    if (knownCodes.length === 0) {
      for (const code of rawCodes) {
        if (this.warnedUnknownCodes.has(code)) continue
        this.warnedUnknownCodes.add(code)
        this.logger.warn(`unknown RBAC role code on admin ${adminId}: ${code}`)
      }
      return []
    }

    const granted = new Set<AdminPermission>()
    for (const code of knownCodes) {
      const permissions = snapshot.permissionsByRoleCode.get(code) ?? []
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

  private rawRoleCodes(adminId: number): string[] {
    return this.snapshot?.roleCodesByAdmin.get(adminId) ?? []
  }
}
