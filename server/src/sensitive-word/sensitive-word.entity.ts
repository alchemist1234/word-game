import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm'

/**
 * 敏感词表（对齐 doc/运营管理端-技术设计.md §4.3）
 * 数据库为唯一真源，server/data/sensitive-words.json 仅作为初始种子/备份。
 */
@Entity('sensitive_words')
@Index('idx_sensitive_words_enabled', ['enabled'])
@Index('uq_sensitive_words_word', ['word'], { unique: true })
export class SensitiveWordEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: number

  @Column({ type: 'varchar', length: 32 })
  word!: string

  @Column({ type: 'varchar', length: 32, default: 'other' })
  category!: string // abuse | ad | violence | other

  @Column({ type: 'boolean', default: true })
  enabled!: boolean

  @Column({ type: 'varchar', length: 255, nullable: true })
  note!: string | null

  @Column({ type: 'bigint', name: 'created_by', nullable: true })
  createdBy!: number | null

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date
}
