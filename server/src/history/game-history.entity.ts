import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
  Unique,
} from 'typeorm'

/** 玩家最近对局读模型：只保留展示所需摘要，源数据仍以各业务表为准。 */
@Entity('game_history')
@Unique('uq_game_history_source', ['userId', 'kind', 'sourceId'])
@Index('idx_game_history_user_ended', ['userId', 'endedAt', 'id'])
@Index('idx_game_history_ended', ['endedAt'])
export class GameHistoryEntity {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string

  @Column({ name: 'user_id', type: 'bigint' })
  userId!: number

  /** level / daily / challenge / pvp_1v1 / pvp_4p */
  @Column({ type: 'varchar', length: 16 })
  kind!: string

  /** matchId、matchSessionId 或 attempt 的会话 id */
  @Column({ name: 'source_id', type: 'varchar', length: 64 })
  sourceId!: string

  @Column({ type: 'int', default: 0 })
  score!: number

  /** win / lose / draw / rank / stars / challenge_win / challenge_lose / daily */
  @Column({ type: 'varchar', length: 24 })
  outcome!: string

  @Column({ type: 'int', nullable: true })
  rank!: number | null

  @Column({ type: 'smallint', nullable: true })
  stars!: number | null

  @Column({ name: 'found_count', type: 'int', default: 0 })
  foundCount!: number

  @Column({ type: 'jsonb', default: {} })
  summary!: Record<string, unknown>

  @Column({ name: 'ended_at', type: 'timestamptz' })
  endedAt!: Date

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date
}
