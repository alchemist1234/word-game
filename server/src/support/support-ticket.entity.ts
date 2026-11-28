import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
  Check,
} from 'typeorm'

/** 玩家客服工单 */
@Entity('support_tickets')
@Index('idx_support_tickets_status_updated', ['status', 'updatedAt'])
@Index('idx_support_tickets_user_created', ['userId', 'createdAt'])
@Check(
  'CHK_support_tickets_status',
  `"status" IN ('open', 'processing', 'waiting_user', 'closed')`,
)
@Check(
  'CHK_support_tickets_priority',
  `"priority" IN ('low', 'normal', 'high')`,
)
export class SupportTicketEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: number

  @Column({ type: 'bigint', name: 'user_id' })
  userId!: number

  @Column({ type: 'varchar', length: 128 })
  subject!: string

  @Column({ type: 'varchar', length: 32 })
  category!: string

  @Column({ type: 'varchar', length: 16, default: 'open' })
  status!: string

  @Column({ type: 'varchar', length: 8, default: 'normal' })
  priority!: string

  @Column({ type: 'bigint', name: 'assignee_id', nullable: true })
  assigneeId!: number | null

  @Column({ type: 'timestamptz', name: 'closed_at', nullable: true })
  closedAt!: Date | null

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date
}
