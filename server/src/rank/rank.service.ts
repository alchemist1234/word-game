import { BadRequestException, Injectable, Logger } from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import { DataSource, In, Repository } from 'typeorm'
import { Interval } from '@nestjs/schedule'
import Redis from 'ioredis'
import { Inject } from '@nestjs/common'
import { REDIS_TOKEN } from '../common/redis.module'
import { UserEntity } from '../user/user.entity'
import { MatchEntity } from '../match/match.entity'
import { MatchPlayerEntity } from '../match/match-player.entity'
import { LeaderboardSnapshotEntity } from '../leaderboard/leaderboard-snapshot.entity'
import { cstDateStr, cstMonthRange, cstMonthStr } from '../common/time'
import { UPDATE_LEADERBOARD_SCRIPT } from '../game/redis-scripts'
import { SeasonSettlementEntity } from './season-settlement.entity'
import { AchievementService } from '../achievement/achievement.service'

const SEASON_KEEP_RATIO = 0.6
const SEASON_TOP_PERCENT = 1
const SEASON_TOP10_PERCENT = 10
const SEASON_DIAMOND_TOP = 500
const SEASON_DIAMOND_TOP10 = 200
const SEASON_DIAMOND_TIER5 = 100
const SEASON_COIN_DEFAULT = 200
// 必须按分数降序；settleRankSeason 的 SQL CASE 与 recalcTier 共用这份顺序。
const RANK_TIER_SCORES: Array<[number, number]> = [
  [1000, 5],
  [600, 4],
  [300, 3],
  [100, 2],
]

/**
 * 仅按分数映射 1..5 段位；6/7 段位由 settleRankSeason 的 SQL 按月榜百分位授予。
 */
export function recalcTier(score: number): number {
  return RANK_TIER_SCORES.find(([threshold]) => score >= threshold)?.[1] ?? 1
}

export function calcRankDelta(myTier: number, oppTier: number, result: 'win' | 'lose' | 'draw'): number {
  const diff = oppTier - myTier
  if (result === 'win') {
    return Math.max(10, 20 + diff * 2)
  }
  if (result === 'lose') {
    return Math.max(-15, -10 + diff) // negative
  }
  return result === 'draw' ? 5 : 0
}

@Injectable()
export class RankService {
  private readonly logger = new Logger(RankService.name)
  constructor(
    @InjectRepository(UserEntity) private readonly userRepo: Repository<UserEntity>,
    @InjectRepository(MatchPlayerEntity) private readonly mpRepo: Repository<MatchPlayerEntity>,
    @InjectRepository(LeaderboardSnapshotEntity) private readonly snapRepo: Repository<LeaderboardSnapshotEntity>,
    @InjectRepository(SeasonSettlementEntity) private readonly seasonRepo: Repository<SeasonSettlementEntity>,
    @InjectDataSource() private readonly dataSource: DataSource,
    @Inject(REDIS_TOKEN) private readonly redis: Redis,
    private readonly achievementService: AchievementService,
  ) {}

  async getRankMe(userId: number): Promise<{
    rankTier: number
    rankScore: number
    wins: number
    losses: number
    draws: number
    winRate: number
    season: string
  }> {
    const user = await this.userRepo.findOne({ where: { id: userId } })
    const season = cstMonthStr(new Date())
    const { start: seasonStart, end: seasonEnd } = cstMonthRange(season)
    // 用 join 把赛季/模式/状态条件下推，避免拉取用户全部历史对局和超长 IN 列表。
    const rows = await this.mpRepo
      .createQueryBuilder('mp')
      .innerJoin(MatchEntity, 'm', 'm.id = mp.matchId')
      .select('m."winnerId"', 'winnerId')
      .where('mp.userId = :userId', { userId })
      .andWhere('mp.isAi = false')
      .andWhere("m.mode = 'ranked'")
      .andWhere("m.status <> 'ongoing'")
      .andWhere('m.endedAt >= :start AND m.endedAt < :end', {
        start: seasonStart,
        end: seasonEnd,
      })
      .getRawMany<{ winnerId: string | null }>()
    let wins = 0
    let losses = 0
    let draws = 0
    for (const row of rows) {
      // winnerId 为空表示平局；4p 中只有最终 winnerId 计胜，其余计负。
      if (row.winnerId === null || row.winnerId === undefined) draws += 1
      else if (Number(row.winnerId) === userId) wins += 1
      else losses += 1
    }
    const total = wins + losses
    const winRate = total > 0 ? Math.round((wins / total) * 100) / 100 : 0
    return {
      rankTier: user?.rankTier ?? 1,
      rankScore: user?.rankScore ?? 0,
      wins,
      losses,
      draws,
      winRate,
      season,
    }
  }

  async updateRankAfterMatch(
    userId: number,
    oppTier: number,
    result: 'win' | 'lose' | 'draw',
    score = 0,
  ): Promise<void> {
    if (userId < 0) return // AI skip
    const newTier = await this.dataSource.transaction(async (manager) => {
      const user = await manager.findOne(UserEntity, {
        where: { id: userId },
        lock: { mode: 'pessimistic_write' },
      })
      if (!user) return null
      const delta = calcRankDelta(user.rankTier, oppTier, result)
      const newScore = user.rankScore + delta
      const tier = user.rankTier >= 6 ? user.rankTier : recalcTier(newScore)
      user.rankScore = newScore
      user.rankTier = tier
      await manager.save(user)
      return tier
    })
    if (newTier === null) return
    await this.redis.eval(
      UPDATE_LEADERBOARD_SCRIPT,
      1,
      `lb:ranked:${cstMonthStr(new Date())}`,
      userId.toString(),
      Math.max(0, score).toString(),
    )
    try {
      await this.achievementService.check(userId, 'rank', { tier: newTier })
    } catch (error) {
      this.logger.warn(`rank achievement check failed: ${(error as Error).message}`)
    }
  }

  async getRankLeaderboard(userId: number, season?: string): Promise<{
    season: string
    mine: { userId: number; nickname: string; score: number; rank: number; rankTier: number } | null
    list: Array<{ userId: number; nickname: string; score: number; rankTier: number }>
  }> {
    const period = season || cstMonthStr(new Date())
    if (!/^\d{6}$/.test(period)) {
      throw new BadRequestException('INVALID_SEASON')
    }
    const key = `lb:ranked:${period}`
    const raw = await this.redis.zrevrange(key, 0, 49, 'WITHSCORES')
    const entries: Array<{ userId: number; score: number; rank: number }> = []
    for (let i = 0; i < raw.length; i += 2) {
      const member = raw[i]
      const score = raw[i + 1]
      if (member !== undefined && score !== undefined) {
        entries.push({
          userId: Number.parseInt(member, 10),
          score: Number.parseInt(score, 10),
          rank: Math.floor(i / 2) + 1,
        })
      }
    }
    const userIds = [...new Set([userId, ...entries.map((entry) => entry.userId)])]
    const users = userIds.length > 0
      ? await this.userRepo.find({ where: { id: In(userIds) } })
      : []
    const userMap = new Map(users.map((user) => [Number(user.id), user]))
    const list = entries.map((entry) => {
      const user = userMap.get(entry.userId)
      return {
        userId: entry.userId,
        nickname: user?.nickname ?? `玩家${entry.userId}`,
        score: entry.score,
        rankTier: user?.rankTier ?? 1,
      }
    })
    const mineScore = await this.redis.zscore(key, userId.toString())
    let mine: { userId: number; nickname: string; score: number; rank: number; rankTier: number } | null = null
    if (mineScore !== null) {
      const mineRankRaw = await this.redis.zrevrank(key, userId.toString())
      const user = userMap.get(userId)
      mine = {
        userId,
        nickname: user?.nickname ?? `玩家${userId}`,
        score: Number.parseInt(mineScore, 10),
        rank: mineRankRaw === null ? -1 : mineRankRaw + 1,
        rankTier: user?.rankTier ?? 1,
      }
    }
    return { season: period, mine, list }
  }

  // 赛季结算：按月榜名次授予 6/7 档，保留 60% 排位分，并发放一次奖励。
  async settleRankSeason(monthStr: string): Promise<void> {
    const alreadySettled = await this.seasonRepo.findOne({ where: { period: monthStr } })
    if (alreadySettled) {
      this.logger.log(`Rank season ${monthStr} already settled`)
      return
    }
    try {
      await this.dataSource.transaction(async (manager) => {
        // 先抢占唯一 period；并发 cron 只有一方能进入奖励循环。
        await manager.save(
          manager.create(SeasonSettlementEntity, {
            period: monthStr,
            userCount: 0,
          }),
        )
        // 单条集合更新替代全表加载 + 逐用户 save，避免大事务内存和往返放大。
        const tierCases = RANK_TIER_SCORES.map(
          ([score, tier]) =>
            `WHEN FLOOR(r.old_score * ${SEASON_KEEP_RATIO}) >= ${score} THEN ${tier}`,
        ).join(' ')
        // percentile = rn / total <= TOP / 100，等价于整数比较，避免除零/浮点边界。
        const topCondition = `r.rn * 100 <= r.total * ${SEASON_TOP_PERCENT}`
        const top10Condition = `r.rn * 100 <= r.total * ${SEASON_TOP10_PERCENT}`
        const meta = manager.getRepository(UserEntity).metadata
        const table = meta.tableName
        const rankScore = meta.findColumnWithPropertyName('rankScore')?.databaseName ?? 'rankScore'
        const rankTier = meta.findColumnWithPropertyName('rankTier')?.databaseName ?? 'rankTier'
        const coins = meta.findColumnWithPropertyName('coins')?.databaseName ?? 'coins'
        const diamonds = meta.findColumnWithPropertyName('diamonds')?.databaseName ?? 'diamonds'
        const [summary] = await manager.query<
          Array<{ total: number; updated: number; top: number }>
        >(`
          WITH ranked AS (
            SELECT
              id,
              "${rankTier}" AS old_tier,
              "${rankScore}" AS old_score,
              ROW_NUMBER() OVER (ORDER BY "${rankScore}" DESC, id ASC) AS rn,
              COUNT(*) OVER() AS total
            FROM "${table}"
          ),
          updated AS (
            UPDATE "${table}" u SET
              "${rankScore}" = FLOOR(r.old_score * ${SEASON_KEEP_RATIO})::int,
              "${rankTier}" = CASE
                WHEN ${topCondition} THEN 7
                WHEN ${top10Condition} THEN 6
                ${tierCases}
                ELSE 1
              END,
              "${coins}" = u."${coins}" + CASE
                WHEN ${topCondition}
                  OR r.old_tier = 7
                  OR ${top10Condition}
                  OR r.old_tier IN (6, 5)
                THEN 0
                ELSE ${SEASON_COIN_DEFAULT}
              END,
              "${diamonds}" = u."${diamonds}" + CASE
                WHEN ${topCondition} OR r.old_tier = 7 THEN ${SEASON_DIAMOND_TOP}
                WHEN ${top10Condition} OR r.old_tier = 6 THEN ${SEASON_DIAMOND_TOP10}
                WHEN r.old_tier = 5 THEN ${SEASON_DIAMOND_TIER5}
                ELSE 0
              END
            FROM ranked r
            WHERE u.id = r.id
            RETURNING 1
          )
          SELECT
            (SELECT COUNT(*) FROM ranked)::int AS total,
            (SELECT COUNT(*) FROM updated)::int AS updated,
            (SELECT COALESCE(MAX(old_score), 0) FROM ranked)::int AS top
        `)
        if (!summary || !Number.isFinite(Number(summary.total))) {
          throw new Error('rank season settlement returned no summary')
        }
        const total = Number(summary.total)
        const updated = Number(summary.updated)
        if (updated !== total) {
          throw new Error(
            `rank season settlement updated ${updated}/${total} users`,
          )
        }
        await manager.update(
          SeasonSettlementEntity,
          { period: monthStr },
          { userCount: total },
        )
        this.logger.log(
          `Settled rank season ${monthStr}: users=${total}, top=${summary.top}`,
        )
      })
    } catch (error) {
      // 唯一键竞争表示另一实例已完成；其他错误继续上抛给监控/补偿任务。
      const raced = await this.seasonRepo.findOne({ where: { period: monthStr } })
      if (!raced) throw error
      this.logger.log(`Rank season ${monthStr} settled by another worker`)
    }
  }

  @Interval(5 * 60 * 1000)
  async checkSeasonRollover(): Promise<void> {
    const today = cstDateStr(new Date())
    if (!today.endsWith('-01')) return
    const previous = cstMonthStr(new Date(Date.now() - 2 * 24 * 60 * 60 * 1000))
    const current = cstMonthStr(new Date())
    if (previous !== current) {
      await this.settleRankSeason(previous).catch((error: unknown) => {
        this.logger.warn(`rank season rollover failed: ${String(error)}`)
      })
    }
  }
}
