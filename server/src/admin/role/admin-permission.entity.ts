import { Entity, PrimaryColumn, Column, CreateDateColumn } from 'typeorm'

/** RBAC 权限点目录（code 即 @RequirePermission 使用的权限码） */
@Entity('admin_permissions')
export class AdminPermissionEntity {
  @PrimaryColumn({ type: 'varchar', length: 64 })
  code!: string

  @Column({ type: 'varchar', length: 64 })
  name!: string

  @Column({ type: 'varchar', length: 255, nullable: true })
  description!: string | null

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date
}
