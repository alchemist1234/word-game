import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
  Unique,
} from 'typeorm'

/** 邮件投递记录（每人一封；read/claim 状态） */
@Entity('mail_deliveries')
@Unique('UQ_mail_deliveries_mail_user', ['mailId', 'userId'])
@Index('idx_mail_deliveries_user_created', ['userId', 'createdAt'])
export class MailDeliveryEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: number

  @Column({ type: 'bigint', name: 'mail_id' })
  mailId!: number

  @Column({ type: 'bigint', name: 'user_id' })
  userId!: number

  @Column({ type: 'timestamptz', name: 'read_at', nullable: true })
  readAt!: Date | null

  @Column({ type: 'timestamptz', name: 'claimed_at', nullable: true })
  claimedAt!: Date | null

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date
}
