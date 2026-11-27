import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm'

/** 管理端审计日志：只允许追加，不提供修改/删除 API（技术设计 §4.2） */
@Entity('admin_audit_logs')
@Index('idx_admin_audit_created', ['createdAt'])
@Index('idx_admin_audit_admin_created', ['adminId', 'createdAt'])
@Index('idx_admin_audit_target', ['targetType', 'targetId'])
export class AdminAuditEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: number

  @Column({ type: 'bigint', name: 'admin_id', nullable: true })
  adminId!: number | null

  @Column({ type: 'varchar', length: 32, name: 'actor_name' })
  actorName!: string

  @Column({ type: 'varchar', length: 64 })
  action!: string

  @Column({ type: 'varchar', length: 32, name: 'target_type', nullable: true })
  targetType!: string | null

  @Column({ type: 'varchar', length: 64, name: 'target_id', nullable: true })
  targetId!: string | null

  @Column({ type: 'jsonb', nullable: true })
  before!: Record<string, unknown> | null

  @Column({ type: 'jsonb', nullable: true })
  after!: Record<string, unknown> | null

  @Column({ type: 'varchar', length: 255, nullable: true })
  note!: string | null

  @Column({ type: 'varchar', length: 64, nullable: true })
  ip!: string | null

  @Column({ type: 'varchar', length: 255, name: 'user_agent', nullable: true })
  userAgent!: string | null

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date
}
