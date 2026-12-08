import { Injectable, OnModuleInit, Logger, NotFoundException, BadRequestException, ForbiddenException, Inject } from '@nestjs/common'
import { Interval } from '@nestjs/schedule'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import { DataSource, Repository } from 'typeorm'
import Redis from 'ioredis'
import { v4 as uuidv4 } from 'uuid'
import { REDIS_TOKEN } from '../common/redis.module'
import { GameService, type GameEndResult } from '../game/game.service'
import { DictionaryService } from '../dictionary/dictionary.service'
import { generateGrid } from '../grid-gen/grid-gen'
import { cstDateStr, cstMonthStr, cstDateToDayKey } from '../common/time'
import { DailyChallengeEntity } from './daily-challenge.entity'
import { DailyAttemptEntity } from './daily-attempt.entity'
import { DailyRewardClaimEntity } from './daily-reward-claim.entity'
import { LeaderboardSnapshotEntity } from '../leaderboard/leaderboard-snapshot.entity'
import { UserEntity } from '../user/user.entity'
import { RankService } from '../rank/rank.service'
import { AchievementService } from '../achievement/achievement.service'
import { HistoryService } from '../history/history.service'

const MAX_DAILY_ATTEMPTS = 3
const DAILY_ATTEMPTS_EXHAUSTED = '今日挑战次数已用完'
const DAILY_RESERVATION_TTL_SECONDS = 30 * 60

const RESERVE_DAILY_ATTEMPT_SCRIPT = `
local max = tonumber(ARGV[3])
local current = tonumber(redis.call('GET', KEYS[1]) or ARGV[1])
if current >= max then
  return 0
end
if redis.call('EXISTS', KEYS[1]) == 0 then
  redis.call('SET', KEYS[1], ARGV[1], 'EX', tonumber(ARGV[2]))
end
redis.call('INCR', KEYS[1])
return 1
`

const RELEASE_DAILY_ATTEMPT_SCRIPT = `
local current = redis.call('GET', KEYS[1])
if current and tonumber(current) > 0 then
  return redis.call('DECR', KEYS[1])
end
return 0
`

@Injectable()
export class DailyService implements OnModuleInit {
  private readonly logger = new Logger(DailyService.name)

  constructor(
    private readonly gameService: GameService,
    private readonly dictionaryService: DictionaryService,
    @Inject(REDIS_TOKEN) private readonly redis: Redis,
    @InjectRepository(DailyChallengeEntity)
    private readonly dailyRepo: Repository<DailyChallengeEntity>,
    @InjectRepository(DailyAttemptEntity)
    private readonly attemptRepo: Repository<DailyAttemptEntity>,
    @InjectRepository(LeaderboardSnapshotEntity)
    private readonly snapshotRepo: Repository<LeaderboardSnapshotEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    @InjectRepository(DailyRewardClaimEntity)
    private readonly rewardClaimRepo: Repository<DailyRewardClaimEntity>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly rankService: RankService,
    private readonly achievementService: AchievementService,
    private readonly historyService: HistoryService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.ensureToday()
  }

  @Interval(5 * 60 * 1000)
  async intervalEnsure(): Promise<void> {
    await this.ensureToday()
  }

  async ensureToday(): Promise<DailyChallengeEntity> {
    const today = cstDateStr()
    let entity = await this.dailyRepo.findOne({ where: { date: today } })
    if (entity) return entity
    // settle pending before creating today
    const pending = await this.dailyRepo.find({
      where: { settled: false },
      order: { date: 'DESC' },
    })
    // find most recent not today and not settled
    for (const p of pending) {
      if (p.date !== today) {
        await this.settleDaily(p.date).catch((e) => this.logger.warn(`settleDaily ${p.date} failed: ${(e as Error).message}`))
        break
      }
    }
    // check month rollover: if today is first of month, settle previous month's season
    const month = cstMonthStr(new Date())
    const day = parseInt(today.slice(8, 10), 10)
    if (day === 1) {
      // previous month
      const d = new Date()
      // get previous month string via shifting date to last day of prev month
      const prev = new Date(d.getTime() - 24 * 60 * 60 * 1000 * 2)
      const prevMonth = cstMonthStr(prev)
      if (prevMonth !== month) {
        await this.settleSeason(prevMonth).catch((e) => this.logger.warn(`settleSeason ${prevMonth} failed: ${(e as Error).message}`))
        await this.rankService.settleRankSeason(prevMonth).catch((e) => this.logger.warn(`settleRankSeason ${prevMonth} failed: ${(e as Error).message}`))
      }
    }
    // generate today grid
    const { words, trie } = await this.dictionaryService.loadAll()
    const generated = generateGrid('standard', words, trie)
    const newEntity = this.dailyRepo.create({
      id: uuidv4(),
      date: today,
      gridSeed: `daily-${cstDateToDayKey(today)}`,
      grid: generated.grid,
      targetWords: generated.targetWords,
      potentialWords: generated.potentialWords,
      potentialCount: generated.potentialCount,
      size: generated.size,
      duration: 180,
      settled: false,
    })
    // try save, if duplicate due to race, return existing
    try {
      entity = await this.dailyRepo.save(newEntity)
    } catch {
      entity = (await this.dailyRepo.findOne({ where: { date: today } }))!
    }
    this.logger.log(`Daily challenge ensured for ${today}`)
    return entity
  }

  async settleDaily(dateStr: string): Promise<void> {
    const entity = await this.dailyRepo.findOne({ where: { date: dateStr } })
    if (!entity || entity.settled) return
    const dayKey = cstDateToDayKey(dateStr)
    const lbKey = `lb:daily:${dayKey}`
    const members = await this.redis.zrevrange(lbKey, 0, 99, 'WITHSCORES')
    // members is [member, score, member, score...] depending on ioredis version; handle
    const entries: Array<{ userId: number; score: number }> = []
    for (let i = 0; i < members.length; i += 2) {
      const member = members[i]
      const scoreStr = members[i + 1]
      if (member !== undefined && scoreStr !== undefined) {
        entries.push({ userId: parseInt(member, 10), score: parseInt(scoreStr, 10) })
      }
    }
    // award coins with a durable per-user/date claim in the same PG transaction
    let rewardFailed = false
    for (let i = 0; i < entries.length; i++) {
      const rank = i + 1
      const coins = rank === 1 ? 500 : rank <= 10 ? 200 : 100
      const userId = entries[i].userId
      const alreadyClaimed = await this.rewardClaimRepo.findOne({
        where: { date: dateStr, userId },
      })
      if (alreadyClaimed) continue
      try {
        await this.dataSource.transaction(async (manager) => {
          const existing = await manager.findOne(DailyRewardClaimEntity, {
            where: { date: dateStr, userId },
          })
          if (existing) return
          await manager.save(
            manager.create(DailyRewardClaimEntity, {
              date: dateStr,
              userId,
              coins,
            }),
          )
          await manager.increment(UserEntity, { id: userId }, 'coins', coins)
        })
      } catch (error: unknown) {
        rewardFailed = true
        this.logger.warn(`daily reward ${userId} failed: ${String(error)}`)
      }
    }
    if (rewardFailed) {
      this.logger.warn(`Daily ${dateStr} remains unsettled until all rewards succeed`)
      return
    }
    // archive snapshots
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i]
      const rank = i + 1
      try {
        await this.snapshotRepo.save(
          this.snapshotRepo.create({
            type: 'daily',
            period: dayKey,
            userId: e.userId,
            score: e.score,
            rank,
          }),
        )
      } catch {
        // unique violation ignore
      }
    }
    await this.redis.del(lbKey)
    entity.settled = true
    await this.dailyRepo.save(entity)
    this.logger.log(`Settled daily ${dateStr} with ${entries.length} entries`)
  }

  async settleSeason(monthStr: string): Promise<void> {
    const lbKey = `lb:season:${monthStr}`
    const members = await this.redis.zrevrange(lbKey, 0, 99, 'WITHSCORES')
    const entries: Array<{ userId: number; score: number }> = []
    for (let i = 0; i < members.length; i += 2) {
      const member = members[i]
      const scoreStr = members[i + 1]
      if (member !== undefined && scoreStr !== undefined) {
        entries.push({ userId: parseInt(member, 10), score: parseInt(scoreStr, 10) })
      }
    }
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i]
      const rank = i + 1
      try {
        await this.snapshotRepo.save(
          this.snapshotRepo.create({
            type: 'season',
            period: monthStr,
            userId: e.userId,
            score: e.score,
            rank,
          }),
        )
      } catch (error) {
        this.logger.warn(`season snapshot ${e.userId} failed: ${(error as Error).message}`)
      }
    }
    if (entries.length > 0) await this.redis.del(lbKey)
    this.logger.log(`Settled season ${monthStr} with ${entries.length} entries`)
  }

  async getDailyInfo(userId: number): Promise<{
    date: string
    size: number
    duration: number
    attemptsUsed: number
    attemptsLeft: number
    myBest: number | null
  }> {
    const entity = await this.ensureToday()
    const today = entity.date
    const attempts = await this.attemptRepo.find({ where: { date: today, userId } })
    const attemptsUsed = attempts.length
    const myBest = attempts.length > 0 ? Math.max(...attempts.map((a) => a.score)) : null
    return {
      date: today,
      size: entity.size,
      duration: entity.duration,
      attemptsUsed,
      attemptsLeft: Math.max(0, MAX_DAILY_ATTEMPTS - attemptsUsed),
      myBest,
    }
  }

  async startDaily(userId: number): Promise<{
    matchSessionId: string
    grid: string[][]
    size: number
    duration: number
    date: string
    attemptsLeft: number
  }> {
    const entity = await this.ensureToday()
    const today = entity.date
    const attemptsUsed = await this.attemptRepo.count({ where: { date: today, userId } })
    if (attemptsUsed >= MAX_DAILY_ATTEMPTS) {
      throw new BadRequestException(DAILY_ATTEMPTS_EXHAUSTED)
    }
    const raw = {
      id: entity.gridSeed,
      grid: entity.grid,
      targetWords: entity.targetWords,
      potentialWords: entity.potentialWords,
      potentialCount: entity.potentialCount,
      size: entity.size,
    }
    const res = await this.gameService.createSessionFromRaw(raw, userId, entity.duration)
    await this.redis.hset(`match_session:${res.matchSessionId}`, {
      dailyDate: today,
      isDailyMode: '1',
    })
    return {
      matchSessionId: res.matchSessionId,
      grid: res.grid,
      size: res.size,
      duration: res.duration,
      date: today,
      attemptsLeft: Math.max(0, MAX_DAILY_ATTEMPTS - attemptsUsed),
    }
  }

  async submitDaily(
    userId: number,
    matchSessionId: string,
  ): Promise<{
    saved: boolean
    score: number
    attemptsLeft: number
    myBest: number
    foundCount: number
    foundWords: Array<{ word: string; score: number; rarity: string }>
  }> {
    const session = await this.redis.hgetall(`match_session:${matchSessionId}`)
    if (!session || !session.grid) throw new NotFoundException('对局会话不存在或已过期')
    const sessionUserId = parseInt(session.userId || '0', 10)
    if (sessionUserId !== userId) throw new ForbiddenException('会话不属于当前用户')
    const today = cstDateStr()
    // verify session is daily and for today
    if (session.gridUuid !== `daily-${cstDateToDayKey(today)}` || session.dailyDate !== today) {
      // if session dailyDate mismatches today, check if session belongs to today entity's gridSeed
      const entity = await this.dailyRepo.findOne({ where: { date: today } })
      if (!entity || session.gridUuid !== entity.gridSeed) {
        throw new BadRequestException('非今日每日挑战会话')
      }
    }
    // 幂等快路径：同一会话已提交过则直接返回，不再触发 endGame。
    const prior = await this.attemptRepo.findOne({
      where: { date: today, userId, matchSessionId },
    })
    if (prior) {
      const all = await this.attemptRepo.find({ where: { date: today, userId } })
      const myBest = Math.max(...all.map((a) => a.score))
      await this.recordDailyHistory(userId, prior, today)
      return {
        saved: true,
        score: prior.score,
        attemptsLeft: Math.max(0, MAX_DAILY_ATTEMPTS - all.length),
        myBest,
        foundCount: prior.foundCount,
        foundWords: [],
      }
    }
    const attemptsBefore = await this.attemptRepo.count({
      where: { date: today, userId },
    })
    if (attemptsBefore >= MAX_DAILY_ATTEMPTS) {
      throw new BadRequestException(DAILY_ATTEMPTS_EXHAUSTED)
    }
    // 先占用本次提交名额，再触发结算；失败会回滚名额，避免第 4 局先产生结算副作用。
    const reserved = await this.reserveDailyAttempt(
      today,
      userId,
      attemptsBefore,
    )
    if (!reserved) {
      throw new BadRequestException(DAILY_ATTEMPTS_EXHAUSTED)
    }
    let result: GameEndResult
    try {
      result = await this.gameService.endGame(userId, matchSessionId)
    } catch (error) {
      await this.releaseDailyAttempt(today, userId)
      throw error
    }
    // 事务内 advisory lock + 计数兜底，防止占位 key 与 DB 计数漂移。
    let savedAttempt: DailyAttemptEntity
    let wasExisting = false
    try {
      const saved = await this.dataSource.transaction(async (manager) => {
        await manager.query(
          'SELECT pg_advisory_xact_lock(hashtext($1)::bigint)',
          [`daily:${today}:${userId}`],
        )
        const existing = await manager.findOne(DailyAttemptEntity, {
          where: { date: today, userId, matchSessionId },
        })
        if (existing) return { attempt: existing, existing: true }
        const attemptsCount = await manager.count(DailyAttemptEntity, {
          where: { date: today, userId },
        })
        if (attemptsCount >= MAX_DAILY_ATTEMPTS) {
          throw new BadRequestException(DAILY_ATTEMPTS_EXHAUSTED)
        }
        const attempt = manager.create(DailyAttemptEntity, {
          date: today,
          userId,
          score: result.score,
          foundCount: result.foundWords.length,
          matchSessionId,
        })
        return { attempt: await manager.save(attempt), existing: false }
      })
      savedAttempt = saved.attempt
      wasExisting = saved.existing
    } catch (error) {
      await this.releaseDailyAttempt(today, userId)
      throw error
    }
    if (wasExisting) {
      await this.releaseDailyAttempt(today, userId)
    } else {
      // update leaderboards: daily and season with max logic
      const dayKey = cstDateToDayKey(today)
      const monthKey = cstMonthStr(new Date())
      await this.updateLeaderboard(`lb:daily:${dayKey}`, userId, result.score)
      await this.updateLeaderboard(`lb:season:${monthKey}`, userId, result.score)
    }
    const allAfter = await this.attemptRepo.find({ where: { date: today, userId } })
    await this.recordDailyHistory(userId, savedAttempt, today)
    await this.achievementService.check(userId, 'daily', { count: allAfter.length })
    const myBest = Math.max(...allAfter.map((a) => a.score))
    return {
      saved: true,
      score: savedAttempt.score,
      attemptsLeft: Math.max(0, MAX_DAILY_ATTEMPTS - allAfter.length),
      myBest,
      foundCount: savedAttempt.foundCount,
      foundWords: wasExisting ? [] : result.foundWords,
    }
  }

  private async recordDailyHistory(
    userId: number,
    attempt: DailyAttemptEntity,
    date: string,
  ): Promise<void> {
    await this.historyService.record({
      userId,
      kind: 'daily',
      sourceId: attempt.matchSessionId,
      score: attempt.score,
      outcome: 'daily',
      foundCount: attempt.foundCount,
      endedAt: attempt.createdAt,
      summary: { title: '每日挑战', subtitle: date, date },
    })
  }

  private async reserveDailyAttempt(
    date: string,
    userId: number,
    dbCount: number,
  ): Promise<boolean> {
    const key = this.reservationKey(date, userId)
    const reserved = Number(
      await this.redis.eval(
        RESERVE_DAILY_ATTEMPT_SCRIPT,
        1,
        key,
        dbCount.toString(),
        DAILY_RESERVATION_TTL_SECONDS.toString(),
        MAX_DAILY_ATTEMPTS.toString(),
      ),
    )
    return reserved === 1
  }

  private reservationKey(date: string, userId: number): string {
    return `daily_attempt_reservation:${date}:${userId}`
  }

  private async releaseDailyAttempt(date: string, userId: number): Promise<void> {
    try {
      await this.redis.eval(
        RELEASE_DAILY_ATTEMPT_SCRIPT,
        1,
        this.reservationKey(date, userId),
      )
    } catch (error) {
      this.logger.warn(`daily reservation release failed: ${(error as Error).message}`)
    }
  }

  private async updateLeaderboard(key: string, userId: number, score: number): Promise<void> {
    try {
      const cur = await this.redis.zscore(key, userId.toString())
      const curNum = cur ? parseInt(cur, 10) : null
      if (curNum === null || score > curNum) {
        await this.redis.zadd(key, score.toString(), userId.toString())
      }
    } catch (error) {
      this.logger.warn(`leaderboard update ${key} failed: ${(error as Error).message}`)
    }
  }
}
