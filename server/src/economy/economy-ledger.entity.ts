import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
  Check,
} from 'typeorm'

/** 经济流水：管理端调整、邮件奖励等资产变更的唯一账本（不可修改） */
@Entity('economy_ledger')
@Index('idx_economy_ledger_user_created', ['userId', 'createdAt'])
@Index('idx_economy_ledger_status_created', ['status', 'createdAt'])
@Index('uq_economy_ledger_idempotency', ['idempotencyKey'], {
  unique: true,
  where: `"idempotency_key" IS NOT NULL`,
})
@Check(
  'CHK_economy_ledger_currency',
  `"currency" IN ('coins', 'diamonds', 'stamina')`,
)
@Check(
  'CHK_economy_ledger_status',
  `"status" IN ('applied', 'pending_approval', 'rejected')`,
)
@Check('CHK_economy_ledger_delta', `"delta" <> 0`)
export class EconomyLedgerEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: number

  @Column({ type: 'bigint', name: 'user_id' })
  userId!: number

  @Column({ type: 'varchar', length: 16 })
  currency!: string

  @Column({ type: 'int' })
  delta!: number

  @Column({ type: 'int', name: 'balance_before' })
  balanceBefore!: number

  @Column({ type: 'int', name: 'balance_after' })
  balanceAfter!: number

  @Column({ type: 'varchar', length: 32 })
  source!: string

  @Column({ type: 'varchar', length: 255 })
  reason!: string

  @Column({ type: 'varchar', length: 32, name: 'reference_type', nullable: true })
  referenceType!: string | null

  @Column({ type: 'varchar', length: 64, name: 'reference_id', nullable: true })
  referenceId!: string | null

  @Column({ type: 'bigint', name: 'operator_id', nullable: true })
  operatorId!: number | null

  @Column({ type: 'varchar', length: 128, name: 'idempotency_key', nullable: true })
  idempotencyKey!: string | null

  @Column({ type: 'varchar', length: 16, default: 'applied' })
  status!: string

  @Column({ type: 'bigint', name: 'approved_by', nullable: true })
  approvedBy!: number | null

  @Column({ type: 'timestamptz', name: 'approved_at', nullable: true })
  approvedAt!: Date | null

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date
}
