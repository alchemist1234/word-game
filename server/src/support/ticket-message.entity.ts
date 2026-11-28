import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
  Check,
} from 'typeorm'

/** 工单会话消息（用户 / 管理员 / 系统；internal 为管理员内部备注） */
@Entity('ticket_messages')
@Index('idx_ticket_messages_ticket_created', ['ticketId', 'createdAt'])
@Check(
  'CHK_ticket_messages_sender',
  `"sender_type" IN ('user', 'admin', 'system')`,
)
export class TicketMessageEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: number

  @Column({ type: 'bigint', name: 'ticket_id' })
  ticketId!: number

  @Column({ type: 'varchar', length: 8, name: 'sender_type' })
  senderType!: string

  @Column({ type: 'bigint', name: 'sender_id', nullable: true })
  senderId!: number | null

  @Column({ type: 'text' })
  content!: string

  @Column({ type: 'jsonb', default: [] })
  attachments!: unknown[]

  @Column({ type: 'boolean', default: false })
  internal!: boolean

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date
}
