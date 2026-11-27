import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
  Check,
} from 'typeorm'

/** 管理员账号（对齐 doc/运营管理端-技术设计.md §4.1） */
@Entity('admin_users')
@Index('uq_admin_users_username', ['username'], { unique: true })
@Index('idx_admin_users_status', ['status'])
@Check(
  'CHK_admin_users_role',
  `"role" IN ('super_admin', 'reviewer', 'analyst', 'user_operator', 'economy_operator', 'content_operator', 'support')`,
)
@Check('CHK_admin_users_status', `"status" IN ('active', 'disabled')`)
export class AdminUserEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: number

  @Column({ type: 'varchar', length: 32 })
  username!: string

  /** 密码哈希默认不参与查询，避免列表/Guard 每请求读入内存（显式 addSelect 才返回） */
  @Column({ type: 'varchar', length: 255, name: 'password_hash', select: false })
  passwordHash!: string

  @Column({ type: 'varchar', length: 32 })
  role!: string // 主角色（兼容字段）；权限以 admin_user_roles 的 RBAC 并集为准

  @Column({ type: 'varchar', length: 16, default: 'active' })
  status!: string // active | disabled

  @Column({ type: 'varchar', length: 64, name: 'display_name' })
  displayName!: string

  /** 改密/禁用/强制下线时 +1，JWT 中的 ver 必须一致 */
  @Column({ type: 'int', name: 'token_version', default: 0 })
  tokenVersion!: number

  @Column({ type: 'timestamptz', name: 'last_login_at', nullable: true })
  lastLoginAt!: Date | null

  @Column({
    type: 'timestamptz',
    name: 'password_changed_at',
    default: () => 'now()',
  })
  passwordChangedAt!: Date

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date
}
