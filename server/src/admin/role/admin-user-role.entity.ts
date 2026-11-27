import { Entity, PrimaryColumn, Index } from 'typeorm'

/** 管理员 → 角色（多角色；与 admin_users.role 双写过渡） */
@Entity('admin_user_roles')
@Index('idx_admin_user_roles_role', ['roleId'])
export class AdminUserRoleEntity {
  @PrimaryColumn({ type: 'bigint', name: 'admin_id' })
  adminId!: number

  @PrimaryColumn({ type: 'bigint', name: 'role_id' })
  roleId!: number
}
