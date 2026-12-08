import {
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common'
import { Cron } from '@nestjs/schedule'
import { InjectRepository } from '@nestjs/typeorm'
import { MoreThanOrEqual, Repository } from 'typeorm'
import { GameHistoryEntity } from './game-history.entity'

export const HISTORY_VISIBLE_LIMIT = 20
export const HISTORY_PER_USER_LIMIT = 30
export const HISTORY_RETENTION_DAYS = 90
const CLEANUP_BATCH_SIZE = 5000
const DAY_MS = 24 * 60 * 60 * 1000

export type HistoryKind =
  | 'level'
  | 'daily'
  | 'challenge'
  | 'pvp_1v1'
  | 'pvp_4p'

export type HistoryOutcome =
  | 'win'
  | 'lose'
  | 'draw'
  | 'rank'
  | 'stars'
  | 'challenge_win'
  | 'challenge_lose'
  | 'daily'

export interface GameHistoryEntry {
  userId: number
  kind: HistoryKind
  sourceId: string
  score: number
  outcome: HistoryOutcome
  rank?: number | null
  stars?: number | null
  foundCount?: number
  summary?: Record<string, unknown>
  endedAt?: Date
}

export interface GameHistoryItem {
  id: string
  kind: HistoryKind
  title: string
  subtitle: string | null
  score: number
  outcome: HistoryOutcome
  rank: number | null
  stars: number | null
  foundCount: number
  opponent: { nickname: string; score: number } | null
  endedAt: string
}

export interface GameHistoryDetail extends GameHistoryItem {
  summary: Record<string, unknown>
}

const KIND_TITLES: Record<string, string> = {
  level: '闯关',
  daily: '每日挑战',
  challenge: '好友挑战',
  pvp_1v1: '实时对战',
  pvp_4p: '4 人混战',
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null
}

function asOpponent(value: unknown): { nickname: string; score: number } | null {
  if (!value || typeof value !== 'object') return null
  const item = value as { nickname?: unknown; score?: unknown }
  const nickname = asString(item.nickname)
  if (!nickname) return null
  return {
    nickname,
    score: Number.isFinite(item.score) ? Number(item.score) : 0,
  }
}

@Injectable()
export class HistoryService {
  private readonly logger = new Logger(HistoryService.name)

  constructor(
    @InjectRepository(GameHistoryEntity)
    private readonly repo: Repository<GameHistoryEntity>,
  ) {}

  /** 写入一条历史；失败只记日志，不阻断对局结算。 */
  async record(entry: GameHistoryEntry): Promise<void> {
    if (entry.userId <= 0) return
    try {
      await this.insert(entry)
      await this.trimUser(entry.userId)
    } catch (error) {
      this.logger.warn(
        `record history failed user=${entry.userId} kind=${entry.kind}: ${(error as Error).message}`,
      )
    }
  }

  /** 4 人局等批量写入：并行插入，按用户去重后统一裁剪。 */
  async recordMany(entries: GameHistoryEntry[]): Promise<void> {
    const valid = entries.filter((entry) => entry.userId > 0)
    if (valid.length === 0) return
    const results = await Promise.allSettled(valid.map((entry) => this.insert(entry)))
    results.forEach((result, index) => {
      if (result.status === 'rejected') {
        const entry = valid[index]
        this.logger.warn(
          `record history failed user=${entry.userId} kind=${entry.kind}: ${String(result.reason)}`,
        )
      }
    })
    const userIds = [...new Set(valid.map((entry) => entry.userId))]
    await Promise.all(userIds.map((userId) => this.trimUser(userId)))
  }

  private async insert(entry: GameHistoryEntry): Promise<void> {
    await this.repo.query(
      `INSERT INTO game_history
         (user_id, kind, source_id, score, outcome, rank, stars, found_count, summary, ended_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10)
       ON CONFLICT (user_id, kind, source_id) DO NOTHING`,
      [
        entry.userId,
        entry.kind,
        entry.sourceId,
        Math.max(0, Math.round(entry.score)),
        entry.outcome,
        entry.rank ?? null,
        entry.stars ?? null,
        Math.max(0, Math.round(entry.foundCount ?? 0)),
        JSON.stringify(entry.summary ?? {}),
        entry.endedAt ?? new Date(),
      ],
    )
  }

  /** 玩家最多查看最近 20 局，不做翻页。 */
  async list(userId: number): Promise<{ items: GameHistoryItem[]; limited: boolean }> {
    const cutoff = new Date(Date.now() - HISTORY_RETENTION_DAYS * DAY_MS)
    const rows = await this.repo.find({
      where: { userId, endedAt: MoreThanOrEqual(cutoff) },
      order: { endedAt: 'DESC', id: 'DESC' },
      take: HISTORY_VISIBLE_LIMIT,
    })
    return {
      items: rows.map((row) => this.toItem(row)),
      limited: rows.length >= HISTORY_VISIBLE_LIMIT,
    }
  }

  async getDetail(userId: number, id: string): Promise<GameHistoryDetail> {
    const cutoff = new Date(Date.now() - HISTORY_RETENTION_DAYS * DAY_MS)
    const row = await this.repo.findOne({
      where: { id, userId, endedAt: MoreThanOrEqual(cutoff) },
    })
    if (!row) throw new NotFoundException('对局记录不存在')
    return { ...this.toItem(row), summary: this.detailSummary(row) }
  }

  /** 单用户只保留最近 30 条；展示上限是 20。 */
  private async trimUser(userId: number): Promise<void> {
    try {
      await this.repo.query(
        `DELETE FROM game_history
         WHERE user_id = $1
           AND id IN (
             SELECT id FROM (
               SELECT id,
                      ROW_NUMBER() OVER (
                        ORDER BY ended_at DESC, id DESC
                      ) AS rn
               FROM game_history
               WHERE user_id = $1
             ) ranked
             WHERE rn > $2
           )`,
        [userId, HISTORY_PER_USER_LIMIT],
      )
    } catch (error) {
      this.logger.warn(
        `trim history failed user=${userId}: ${(error as Error).message}`,
      )
    }
  }

  /** 每日低峰清理过期数据，分批避免长事务。 */
  @Cron('0 4 * * *')
  async cleanupExpired(): Promise<void> {
    const cutoff = new Date(Date.now() - HISTORY_RETENTION_DAYS * DAY_MS)
    let total = 0
    try {
      for (;;) {
        const result = await this.repo.query(
          `DELETE FROM game_history
           WHERE id IN (
             SELECT id FROM game_history
             WHERE ended_at < $1
             ORDER BY ended_at
             LIMIT $2
           )
           RETURNING id`,
          [cutoff, CLEANUP_BATCH_SIZE],
        )
        const affected = Array.isArray(result) ? result.length : 0
        total += affected
        if (affected < CLEANUP_BATCH_SIZE) break
      }
      if (total > 0) {
        this.logger.log(`cleaned ${total} expired history rows`)
      }
    } catch (error) {
      this.logger.error(
        `history cleanup failed after ${total} rows: ${(error as Error).message}`,
      )
    }
  }

  private detailSummary(row: GameHistoryEntity): Record<string, unknown> {
    const summary = row.summary ?? {}
    const keysByKind: Record<string, string[]> = {
      level: ['title', 'subtitle', 'levelId', 'objective', 'foundWords'],
      daily: ['title', 'subtitle', 'date'],
      challenge: [
        'title',
        'subtitle',
        'challengeId',
        'challengerNickname',
        'challengerScore',
        'beat',
        'rank',
      ],
      pvp_1v1: ['title', 'subtitle', 'opponent', 'forfeit', 'forfeitReason'],
      pvp_4p: [
        'title',
        'subtitle',
        'ranks',
        'myRank',
        'forfeit',
        'forfeitReason',
      ],
    }
    const allowed = new Set(keysByKind[row.kind] ?? [])
    const result: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(summary)) {
      if (allowed.has(key)) result[key] = value
    }
    return result
  }

  private toItem(row: GameHistoryEntity): GameHistoryItem {
    const summary = row.summary ?? {}
    const title =
      asString(summary.title) ??
      KIND_TITLES[row.kind] ??
      '对局'
    const subtitle = asString(summary.subtitle)
    return {
      id: row.id,
      kind: row.kind as HistoryKind,
      title,
      subtitle,
      score: row.score,
      outcome: row.outcome as HistoryOutcome,
      rank: row.rank,
      stars: row.stars,
      foundCount: row.foundCount,
      opponent: asOpponent(summary.opponent),
      endedAt: row.endedAt.toISOString(),
    }
  }
}
