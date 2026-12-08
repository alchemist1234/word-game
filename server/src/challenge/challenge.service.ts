import { Injectable, NotFoundException, BadRequestException, ForbiddenException, Inject, Logger } from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import { DataSource, In, Repository } from 'typeorm'
import Redis from 'ioredis'
import { v4 as uuidv4 } from 'uuid'
import { REDIS_TOKEN } from '../common/redis.module'
import { GameService } from '../game/game.service'
import { UserEntity } from '../user/user.entity'
import { ChallengeEntity } from './challenge.entity'
import { ChallengeAttemptEntity } from './challenge-attempt.entity'
import { AchievementService } from '../achievement/achievement.service'
import { HistoryService } from '../history/history.service'

export interface ChallengeSubmitResponse {
  saved: boolean
  beat: boolean
  my: {
    score: number
    foundCount: number
    foundWords: Array<{ word: string; score: number; rarity: string }>
  }
  challenger: { nickname: string; score: number }
  rank: number
}

@Injectable()
export class ChallengeService {
  private readonly logger = new Logger(ChallengeService.name)

  constructor(
    private readonly gameService: GameService,
    @Inject(REDIS_TOKEN) private readonly redis: Redis,
    @InjectRepository(ChallengeEntity)
    private readonly challengeRepo: Repository<ChallengeEntity>,
    @InjectRepository(ChallengeAttemptEntity)
    private readonly attemptRepo: Repository<ChallengeAttemptEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly achievementService: AchievementService,
    private readonly historyService: HistoryService,
  ) {}

  async create(userId: number, matchSessionId: string): Promise<{ challengeId: string }> {
    const session = await this.redis.hgetall(`match_session:${matchSessionId}`)
    if (!session || !session.grid) {
      throw new NotFoundException('对局会话不存在或已过期')
    }
    const sessionUserId = parseInt(session.userId || '0', 10)
    if (sessionUserId !== userId) {
      throw new ForbiddenException('无权使用该会话创建挑战')
    }
    const grid = JSON.parse(session.grid) as string[][]
    const size = grid.length
    const gridSeed = session.gridUuid || `challenge-${uuidv4()}`
    const targetWords = session.targetWords ? (JSON.parse(session.targetWords) as string[]) : []
    const potentialWords = session.potentialWords ? (JSON.parse(session.potentialWords) as string[]) : []
    const potentialCount = parseInt(session.potentialCount || '0', 10)
    const score = parseInt(session.score || '0', 10)

    const user = await this.userRepo.findOne({ where: { id: userId } })
    const entity = this.challengeRepo.create({
      id: uuidv4(),
      gridSeed,
      grid,
      targetWords,
      potentialWords,
      potentialCount,
      size,
      duration: 180,
      challengerId: userId,
      challengerScore: score,
      challengerNickname: this.nicknameOf(userId, user?.nickname),
      attempts: 0,
      bestScore: 0,
      bestUserId: null,
    })
    await this.challengeRepo.save(entity)
    return { challengeId: entity.id }
  }

  async getDetail(challengeId: string, viewerUserId: number): Promise<{
    id: string
    gridSeed: string
    duration: number
    challenger: { userId: number; nickname: string; score: number }
    stats: { attemptCount: number; bestScore: number; bestNickname: string | null }
    myBest: number | null
    beatChallenger: boolean
  }> {
    const ch = await this.challengeRepo.findOne({ where: { id: challengeId } })
    if (!ch) throw new NotFoundException('挑战不存在')
    let bestNickname: string | null = null
    if (ch.bestUserId) {
      const u = await this.userRepo.findOne({ where: { id: Number(ch.bestUserId) } })
      bestNickname = this.nicknameOf(Number(ch.bestUserId), u?.nickname)
    }
    let myBest: number | null = null
    let beat = false
    if (viewerUserId) {
      const myAttempts = await this.attemptRepo.find({
        where: { challengeId, userId: viewerUserId },
      })
      if (myAttempts.length > 0) {
        myBest = Math.max(...myAttempts.map((a) => a.score))
        beat = myBest > ch.challengerScore
      }
    }
    return {
      id: ch.id,
      gridSeed: ch.gridSeed,
      duration: ch.duration,
      challenger: {
        userId: Number(ch.challengerId),
        nickname: this.nicknameOf(Number(ch.challengerId), ch.challengerNickname),
        score: ch.challengerScore,
      },
      stats: {
        attemptCount: ch.attempts,
        bestScore: ch.bestScore,
        bestNickname,
      },
      myBest,
      beatChallenger: beat,
    }
  }

  async start(challengeId: string, userId: number): Promise<{
    matchSessionId: string
    grid: string[][]
    size: number
    duration: number
    challenger: { nickname: string; score: number }
  }> {
    const ch = await this.challengeRepo.findOne({ where: { id: challengeId } })
    if (!ch) throw new NotFoundException('挑战不存在')
    const raw = {
      id: ch.gridSeed,
      grid: ch.grid,
      targetWords: ch.targetWords,
      potentialWords: ch.potentialWords,
      potentialCount: ch.potentialCount,
      size: ch.size,
    }
    const res = await this.gameService.createSessionFromRaw(raw, userId, ch.duration)
    await this.redis.hset(`match_session:${res.matchSessionId}`, {
      challengeId: ch.id,
      isChallengeMode: '1',
    })
    return {
      matchSessionId: res.matchSessionId,
      grid: res.grid,
      size: res.size,
      duration: res.duration,
      challenger: {
        nickname: this.nicknameOf(Number(ch.challengerId), ch.challengerNickname),
        score: ch.challengerScore,
      },
    }
  }

  async submit(
    challengeId: string,
    userId: number,
    matchSessionId: string,
  ): Promise<ChallengeSubmitResponse> {
    const ch = await this.challengeRepo.findOne({ where: { id: challengeId } })
    if (!ch) throw new NotFoundException('挑战不存在')
    const session = await this.redis.hgetall(`match_session:${matchSessionId}`)
    if (!session || !session.grid) throw new NotFoundException('对局会话不存在或已过期')
    const sessionUserId = parseInt(session.userId || '0', 10)
    if (sessionUserId !== userId) throw new ForbiddenException('会话不属于当前用户')
    if (session.gridUuid !== ch.gridSeed) {
      throw new BadRequestException('网格不匹配')
    }
    const result = await this.gameService.endGame(userId, matchSessionId)
    const saved = await this.dataSource.transaction(async (manager) => {
      // 同一挑战的 attempts / bestScore 必须串行更新，避免并发提交丢计数。
      const locked = await manager.findOne(ChallengeEntity, {
        where: { id: challengeId },
        lock: { mode: 'pessimistic_write' },
      })
      if (!locked) throw new NotFoundException('挑战不存在')
      const existing = await manager.findOne(ChallengeAttemptEntity, {
        where: { challengeId, matchSessionId },
      })
      if (existing) {
        return { attempt: existing, challenge: locked, created: false }
      }
      const beat = result.score > locked.challengerScore
      const entity = manager.create(ChallengeAttemptEntity, {
        challengeId,
        userId,
        matchSessionId,
        score: result.score,
        foundCount: result.foundWords.length,
        beat,
      })
      const savedAttempt = await manager.save(entity)
      locked.attempts += 1
      if (result.score > locked.bestScore) {
        locked.bestScore = result.score
        locked.bestUserId = userId
      }
      await manager.save(locked)
      return { attempt: savedAttempt, challenge: locked, created: true }
    })
    // 成就检查本身幂等；即使事务已落库，重试也应能补齐奖励。
    try {
      await this.achievementService.check(userId, 'challenge', { count: 1 })
    } catch (error) {
      this.logger.warn(
        `challenge achievement check failed for ${userId}: ${(error as Error).message}`,
      )
    }
    const rank = await this.getRank(challengeId, saved.attempt.score)
    const challengerNickname = this.nicknameOf(
      Number(saved.challenge.challengerId),
      saved.challenge.challengerNickname,
    )
    await this.historyService.record({
      userId,
      kind: 'challenge',
      sourceId: saved.attempt.matchSessionId,
      score: saved.attempt.score,
      outcome: saved.attempt.beat ? 'challenge_win' : 'challenge_lose',
      rank,
      foundCount: saved.attempt.foundCount,
      endedAt: saved.attempt.createdAt,
      summary: {
        title: '好友挑战',
        subtitle: saved.attempt.beat
          ? `击败 ${challengerNickname}`
          : `未超过 ${challengerNickname}`,
        challengeId,
        challengerNickname,
        challengerScore: saved.challenge.challengerScore,
        beat: saved.attempt.beat,
        rank,
      },
    })
    return this.buildSubmitResponse(
      saved.attempt,
      saved.challenge,
      saved.created ? result.foundWords : [],
      rank,
    )
  }

  private buildSubmitResponse(
    attempt: ChallengeAttemptEntity,
    challenge: ChallengeEntity,
    foundWords: Array<{ word: string; score: number; rarity: string }>,
    rank: number,
  ): ChallengeSubmitResponse {
    return {
      saved: true,
      beat: attempt.beat,
      my: {
        score: attempt.score,
        foundCount: attempt.foundCount,
        foundWords,
      },
      challenger: {
        nickname:
          this.nicknameOf(Number(challenge.challengerId), challenge.challengerNickname),
        score: challenge.challengerScore,
      },
      rank,
    }
  }

  private nicknameOf(userId: number, nickname?: string | null): string {
    return nickname?.trim() || `玩家${userId}`
  }

  private async getRank(challengeId: string, score: number): Promise<number> {
    const count = await this.attemptRepo
      .createQueryBuilder('a')
      .where('a.challengeId = :challengeId', { challengeId })
      .andWhere('a.score > :score', { score })
      .getCount()
    return count + 1
  }

  async mine(userId: number): Promise<{
    challenges: Array<{
      challengeId: string
      createdAt: string
      challengerScore: number
      attemptCount: number
      bestScore: number
      bestNickname: string | null
      beaten: boolean
    }>
  }> {
    const list = await this.challengeRepo.find({
      where: { challengerId: userId },
      order: { createdAt: 'DESC' },
    })
    const bestIds = [
      ...new Set(
        list
          .map((ch) => (ch.bestUserId ? Number(ch.bestUserId) : null))
          .filter((id): id is number => id !== null),
      ),
    ]
    const bestUsers = bestIds.length > 0
      ? await this.userRepo.find({ where: { id: In(bestIds) } })
      : []
    const bestUserMap = new Map(
      bestUsers.map((user) => [Number(user.id), user]),
    )
    const challenges = list.map((ch) => {
      const bestUserId = ch.bestUserId ? Number(ch.bestUserId) : null
      const bestNickname =
        bestUserId !== null
          ? this.nicknameOf(bestUserId, bestUserMap.get(bestUserId)?.nickname)
          : null
      return {
        challengeId: ch.id,
        createdAt: ch.createdAt.toISOString(),
        challengerScore: ch.challengerScore,
        attemptCount: ch.attempts,
        bestScore: ch.bestScore,
        bestNickname,
        beaten: ch.bestScore > ch.challengerScore,
      }
    })
    return { challenges }
  }
}
