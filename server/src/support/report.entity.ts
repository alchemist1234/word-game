import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
  Check,
} from 'typeorm'

/** 玩家举报（实时对局/词库/用户） */
@Entity('reports')
@Index('idx_reports_status_created', ['status', 'createdAt'])
@Index('idx_reports_reporter_created', ['reporterId', 'createdAt'])
@Index('idx_reports_target', ['targetType', 'targetId'])
@Check(
  'CHK_reports_status',
  `"status" IN ('pending', 'processing', 'resolved', 'rejected')`,
)
@Check(
  'CHK_reports_target_type',
  `"target_type" IN ('user', 'word', 'match', 'other')`,
)
@Check('CHK_reports_priority', `"priority" IN ('low', 'normal', 'high')`)
export class ReportEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: number

  @Column({ type: 'bigint', name: 'reporter_id' })
  reporterId!: number

  @Column({ type: 'varchar', length: 16, name: 'target_type' })
  targetType!: string

  @Column({ type: 'varchar', length: 64, name: 'target_id' })
  targetId!: string

  @Column({ type: 'varchar', length: 32 })
  reason!: string

  @Column({ type: 'text', nullable: true })
  detail!: string | null

  @Column({ type: 'jsonb', nullable: true })
  evidence!: Record<string, unknown> | null

  @Column({ type: 'varchar', length: 16, default: 'pending' })
  status!: string

  @Column({ type: 'varchar', length: 8, default: 'normal' })
  priority!: string

  @Column({ type: 'bigint', name: 'assignee_id', nullable: true })
  assigneeId!: number | null

  @Column({ type: 'varchar', length: 255, name: 'resolution_note', nullable: true })
  resolutionNote!: string | null

  @Column({ type: 'bigint', name: 'resolved_by', nullable: true })
  resolvedBy!: number | null

  @Column({ type: 'timestamptz', name: 'resolved_at', nullable: true })
  resolvedAt!: Date | null

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date
}
