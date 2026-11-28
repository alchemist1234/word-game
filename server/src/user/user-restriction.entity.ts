import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
  Check,
} from 'typeorm'

/** 玩家限制：封禁 / 登录限制（禁言预留） */
@Entity('user_restrictions')
@Index('idx_user_restrictions_user_status', ['userId', 'status'])
@Index('idx_user_restrictions_status_ends', ['status', 'endsAt'])
@Check(
  'CHK_user_restrictions_type',
  `"type" IN ('ban', 'login_block', 'mute')`,
)
@Check(
  'CHK_user_restrictions_status',
  `"status" IN ('active', 'revoked')`,
)
export class UserRestrictionEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: number

  @Column({ type: 'bigint', name: 'user_id' })
  userId!: number

  @Column({ type: 'varchar', length: 16 })
  type!: string

  @Column({ type: 'varchar', length: 255 })
  reason!: string

  @Column({ type: 'varchar', length: 16, default: 'active' })
  status!: string

  @Column({ type: 'timestamptz', name: 'starts_at', default: () => 'now()' })
  startsAt!: Date

  /** null = 永久 */
  @Column({ type: 'timestamptz', name: 'ends_at', nullable: true })
  endsAt!: Date | null

  @Column({ type: 'bigint', name: 'created_by', nullable: true })
  createdBy!: number | null

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date

  @Column({ type: 'bigint', name: 'revoked_by', nullable: true })
  revokedBy!: number | null

  @Column({ type: 'timestamptz', name: 'revoked_at', nullable: true })
  revokedAt!: Date | null
}
