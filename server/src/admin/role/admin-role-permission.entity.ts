import { Entity, PrimaryColumn, Column, Index } from 'typeorm'

/** 角色 → 权限点（RBAC 唯一真源） */
@Entity('admin_role_permissions')
@Index('idx_admin_role_permissions_permission', ['permissionCode'])
export class AdminRolePermissionEntity {
  @PrimaryColumn({ type: 'bigint', name: 'role_id' })
  roleId!: number

  @PrimaryColumn({ type: 'varchar', length: 64, name: 'permission_code' })
  permissionCode!: string
}
