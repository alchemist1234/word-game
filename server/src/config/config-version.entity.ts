import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
  Check,
} from 'typeorm'

/** 配置中心版本（技术设计 §15.2） */
@Entity('config_versions')
@Index('uq_config_versions_ns_version', ['namespace', 'version'], { unique: true })
@Index('idx_config_versions_status', ['namespace', 'status'])
@Index('uq_config_versions_ns_published', ['namespace'], {
  unique: true,
  where: `"status" = 'published'`,
})
@Check('CHK_config_versions_status', `"status" IN ('draft', 'published', 'archived')`)
export class ConfigVersionEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: number

  @Column({ type: 'varchar', length: 32 })
  namespace!: string

  @Column({ type: 'int' })
  version!: number

  /** draft | published | archived */
  @Column({ type: 'varchar', length: 16, default: 'draft' })
  status!: string

  @Column({ type: 'jsonb' })
  payload!: Record<string, unknown> | unknown[]

  @Column({ type: 'varchar', length: 64 })
  checksum!: string

  @Column({ type: 'bigint', name: 'created_by', nullable: true })
  createdBy!: number | null

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date

  @Column({ type: 'bigint', name: 'published_by', nullable: true })
  publishedBy!: number | null

  @Column({ type: 'timestamptz', name: 'published_at', nullable: true })
  publishedAt!: Date | null

  @Column({ type: 'timestamptz', name: 'effective_at', nullable: true })
  effectiveAt!: Date | null

  @Column({ type: 'int', name: 'rollback_from', nullable: true })
  rollbackFrom!: number | null

  @Column({ type: 'varchar', length: 255, nullable: true })
  note!: string | null
}
