import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
  Check,
} from 'typeorm'

export type MailAudience =
  | { type: 'all' }
  | { type: 'user'; userId: number }

export interface MailReward {
  coins?: number
  diamonds?: number
  stamina?: number
}

/** 游戏内邮件（全服或指定用户） */
@Entity('mail_messages')
@Index('idx_mail_messages_status_scheduled', ['status', 'scheduledAt'])
@Check(
  'CHK_mail_messages_status',
  `"status" IN ('draft', 'scheduled', 'sent', 'cancelled')`,
)
export class MailMessageEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: number

  @Column({ type: 'varchar', length: 128 })
  title!: string

  @Column({ type: 'text' })
  body!: string

  @Column({ type: 'bigint', name: 'sender_id', nullable: true })
  senderId!: number | null

  @Column({ type: 'jsonb' })
  audience!: MailAudience

  @Column({ type: 'jsonb', nullable: true })
  reward!: MailReward | null

  @Column({ type: 'varchar', length: 16, default: 'draft' })
  status!: string

  @Column({ type: 'timestamptz', name: 'scheduled_at', nullable: true })
  scheduledAt!: Date | null

  @Column({ type: 'timestamptz', name: 'expires_at', nullable: true })
  expiresAt!: Date | null

  @Column({ type: 'bigint', name: 'created_by', nullable: true })
  createdBy!: number | null

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date
}
