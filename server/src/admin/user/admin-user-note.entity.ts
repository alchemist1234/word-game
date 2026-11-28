import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm'

/** 管理员对玩家的备注（追加式） */
@Entity('admin_user_notes')
@Index('idx_admin_user_notes_user_created', ['userId', 'createdAt'])
export class AdminUserNoteEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: number

  @Column({ type: 'bigint', name: 'user_id' })
  userId!: number

  @Column({ type: 'bigint', name: 'admin_id' })
  adminId!: number

  @Column({ type: 'varchar', length: 1000 })
  content!: string

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date
}
