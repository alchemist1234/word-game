import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
  Check,
} from 'typeorm'

/** 游戏内公告 */
@Entity('announcements')
@Index('idx_announcements_status_start', ['status', 'startAt'])
@Check(
  'CHK_announcements_status',
  `"status" IN ('draft', 'published', 'archived')`,
)
export class AnnouncementEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: number

  @Column({ type: 'varchar', length: 128 })
  title!: string

  @Column({ type: 'text' })
  body!: string

  @Column({ type: 'jsonb', default: [] })
  platforms!: string[]

  @Column({ type: 'timestamptz', name: 'start_at', default: () => 'now()' })
  startAt!: Date

  @Column({ type: 'timestamptz', name: 'end_at', nullable: true })
  endAt!: Date | null

  @Column({ type: 'varchar', length: 16, default: 'draft' })
  status!: string

  @Column({ type: 'bigint', name: 'created_by', nullable: true })
  createdBy!: number | null

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date
}
