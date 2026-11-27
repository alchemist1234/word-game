import {
  Entity,
  PrimaryColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm'

/**
 * 管理员 MFA（TOTP）。
 * secret 使用服务端密钥加密存储，recovery codes 只存 SHA-256 哈希。
 */
@Entity('admin_mfa')
export class AdminMfaEntity {
  @PrimaryColumn({ type: 'bigint', name: 'admin_id' })
  adminId!: number

  @Column({ type: 'text', name: 'secret_encrypted' })
  secretEncrypted!: string

  @Column({ type: 'jsonb', name: 'recovery_codes_hashed', default: [] })
  recoveryCodesHashed!: string[]

  @Column({ type: 'timestamptz', name: 'enabled_at', nullable: true })
  enabledAt!: Date | null

  @Column({ type: 'timestamptz', name: 'last_used_at', nullable: true })
  lastUsedAt!: Date | null

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date
}
