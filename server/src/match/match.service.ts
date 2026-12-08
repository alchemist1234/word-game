import {
  Injectable,
  Inject,
  Logger,
  NotFoundException,
  OnModuleDestroy,
} from '@nestjs/common'
import { Interval } from '@nestjs/schedule'
import { InjectRepository } from '@nestjs/typeorm'
import { In, Repository } from 'typeorm'
import type { WebSocket } from 'ws'
import Redis from 'ioredis'
import { v4 as uuidv4 } from 'uuid'
import { REDIS_TOKEN } from '../common/redis.module'
import { GameService } from '../game/game.service'
import { GridPoolService } from '../grid-pool/grid-pool.service'
import { UserEntity } from '../user/user.entity'
import { MatchEntity } from './match.entity'
import { MatchPlayerEntity } from './match-player.entity'
import { decideWinner, type PlayerStats } from './match-decision'
import { AiService } from '../ai/ai.service'
import { RankService } from '../rank/rank.service'
import { AchievementService } from '../achievement/achievement.service'
import { EconomyService } from '../economy/economy.service'
import { HistoryService } from '../history/history.service'
import {
  CLAIM_QUEUE_META_SCRIPT,
  ENQUEUE_QUEUE_SCRIPT,
  RELEASE_QUEUE_LOCK_SCRIPT,
  RELEASE_QUEUE_META_SCRIPT,
} from './match.redis'
import type {
  MatchMode,
  MatchRoom,
  QueueStatusResult,
  RoomPlayer,
} from './match.types'
import { buildBattle4pPlayers, playerDisplayName, publicUserId } from './match.presenter'
import {
  COUNTDOWN_SEC,
  DISCONNECT_GRACE_MS,
  MATCH_DURATION,
  MATCH_TIERS,
  QUEUE_CONNECT_GRACE_MS,
  QUEUE_ENTRY_TTL_SECONDS,
  QUEUE_LOCK_TTL_SECONDS,
  QUEUE_STALE_MS,
  AI_JOIN_STAGGER_MS,
  aiFillDelayMs,
  resolveAiFillAt,
  WS_OPEN,
} from './match.constants'
import {
  avgTier,
  broadcastScores,
  isUserConnected,
  cancelQueue,
  cancelQueue4p,
  getQueueStatus,
  normalizeMode,
  startAiDriving,
} from './match.runtime'

@Injectable()
export class MatchService implements OnModuleDestroy {
  private readonly logger = new Logger(MatchService.name)
  private readonly sendToUser = (
    userId: number,
    event: string,
    data: unknown,
  ): void => this.broadcastToUser(userId, event, data)
  private readonly rooms = new Map<string, MatchRoom>()
  private readonly playerMatch = new Map<number, string>()
  private readonly userClients = new Map<number, WebSocket>()
  private aiIdSeq = -1

  registerClient(userId: number, client: WebSocket): void {
    this.userClients.set(userId, client)
  }
  isCurrentClient(userId: number, client: WebSocket): boolean {
    return this.userClients.get(userId) === client
  }
  unregisterClient(userId: number, client: WebSocket): void {
    if (this.userClients.get(userId) === client) this.userClients.delete(userId)
  }
  broadcastToUser(userId: number, event: string, data: unknown): void {
    if (userId < 0) return
    const client = this.userClients.get(userId)
    if (client && client.readyState === WS_OPEN) client.send(JSON.stringify({ event, data }))
  }

  constructor(
    private readonly gameService: GameService,
    private readonly gridPoolService: GridPoolService,
    @Inject(REDIS_TOKEN) private readonly redis: Redis,
    @InjectRepository(UserEntity) private readonly userRepo: Repository<UserEntity>,
    @InjectRepository(MatchEntity) private readonly matchRepo: Repository<MatchEntity>,
    @InjectRepository(MatchPlayerEntity) private readonly matchPlayerRepo: Repository<MatchPlayerEntity>,
    private readonly aiService: AiService,
    private readonly rankService: RankService,
    private readonly achievementService: AchievementService,
    private readonly economyService: EconomyService,
    private readonly historyService: HistoryService,
  ) {}

  private async acquireQueueLock(key: string): Promise<string | null> {
    const token = uuidv4()
    const acquired = await this.redis.set(
      key,
      token,
      'EX',
      QUEUE_LOCK_TTL_SECONDS,
      'NX',
    )
    return acquired === 'OK' ? token : null
  }

  private async releaseQueueLock(key: string, token: string): Promise<void> {
    try {
      await this.redis.eval(RELEASE_QUEUE_LOCK_SCRIPT, 1, key, token)
    } catch (error) {
      this.logger.warn(`release queue lock failed: ${(error as Error).message}`)
    }
  }

  private async claimQueueUser(metaKey: string, token: string): Promise<boolean> {
    const result = await this.redis.eval(
      CLAIM_QUEUE_META_SCRIPT,
      1,
      metaKey,
      token,
      Date.now().toString(),
      (30 * 1000).toString(),
    )
    return Number(result) === 1
  }

  private async releaseQueueUser(metaKey: string, token: string): Promise<void> {
    await this.redis.eval(RELEASE_QUEUE_META_SCRIPT, 1, metaKey, token)
  }

  onModuleDestroy(): void {
    for (const room of this.rooms.values()) {
      if (room.ticker) clearInterval(room.ticker)
      for (const t of room.aiTimers.values()) clearTimeout(t)
      for (const [, p] of room.players) if (p.disconnectTimer) clearTimeout(p.disconnectTimer)
    }
  }

  // ===== 匹配队列 (1v1 + 4p) =====

  async queue(userId: number, opts?: { size?: number; mode?: string }): Promise<{ status: string; matchId?: string }> {
    const size = opts?.size === 4 ? 4 : 2
    const mode = normalizeMode(opts?.mode)
    const existing = this.playerMatch.get(userId)
    if (existing) {
      const room = this.rooms.get(existing)
      if (room && room.status !== 'finished') return { status: 'matched', matchId: existing }
      this.leaveMatch(userId, existing)
    }
    await this.cancelQueue(userId)
    await this.cancelQueue4p(userId)
    const user = await this.userRepo.findOne({ where: { id: userId } })
    const tier = Math.min(Math.max(user?.rankTier ?? 1, 1), 7)
    const now = Date.now()
    const aiFillAt = now + aiFillDelayMs(mode, size)
    if (size === 4) {
      const queueKey = `match_queue_4p:${mode}:${tier}`
      const metaKey = `match_queue_4p_meta:${userId}`
      await this.redis.eval(
        ENQUEUE_QUEUE_SCRIPT,
        2,
        queueKey,
        metaKey,
        userId.toString(),
        tier.toString(),
        now.toString(),
        mode,
        QUEUE_ENTRY_TTL_SECONDS.toString(),
        aiFillAt.toString(),
      )
      await this.tryPairQueue4p(tier, mode)
    } else {
      const queueKey = `match_queue:${mode}:${tier}`
      const metaKey = `match_queue_meta:${userId}`
      await this.redis.eval(
        ENQUEUE_QUEUE_SCRIPT,
        2,
        queueKey,
        metaKey,
        userId.toString(),
        tier.toString(),
        now.toString(),
        mode,
        QUEUE_ENTRY_TTL_SECONDS.toString(),
        aiFillAt.toString(),
      )
      await this.tryPairQueue(tier, mode)
    }
    return { status: 'queued' }
  }

  async queueStatus(
    userId: number,
    opts?: { size?: number },
  ): Promise<QueueStatusResult> {
    return getQueueStatus(
      this.redis,
      this.userRepo,
      this.rooms,
      this.playerMatch,
      userId,
      opts ? { size: opts.size } : undefined,
    )
  }

  async cancelQueue(userId: number): Promise<{ cancelled: boolean }> {
    return cancelQueue(this.redis, userId)
  }
  async cancelQueue4p(userId: number): Promise<{ cancelled: boolean }> {
    return cancelQueue4p(this.redis, userId)
  }

  async abandon(userId: number): Promise<void> {
    const matchId = this.playerMatch.get(userId)
    await this.cancelQueue(userId)
    await this.cancelQueue4p(userId)
    if (!matchId) return
    const room = this.rooms.get(matchId)
    const player = room?.players.get(userId)
    if (!room || room.status === 'finished' || !player) {
      this.playerMatch.delete(userId)
      room?.players.delete(userId)
      return
    }
    this.logger.warn(`Match ${matchId}: user ${userId} abandoned`)
    if (room.type === 'pvp_4p') {
      await this.finishMatch4p(matchId, userId, 'abandon')
    } else {
      await this.finishMatch(matchId, userId, 'abandon')
    }
  }

  @Interval(1000)
  async scanQueues(): Promise<void> {
    for (const mode of ['casual', 'ranked'] as const) {
      for (const tier of MATCH_TIERS) {
        await this.tryPairQueue(tier, mode)
        await this.tryPairQueue4p(tier, mode)
      }
    }
  }

  private async tryPairQueue(tier: number, mode: MatchMode): Promise<void> {
    const lockKey = `match-queue-lock:1v1:${mode}:${tier}`
    const lockToken = await this.acquireQueueLock(lockKey)
    if (!lockToken) return
    const key = `match_queue:${mode}:${tier}`
    const metaPrefix = 'match_queue_meta:'
    try {
      const ids = await this.redis.lrange(key, 0, -1)
      const picked: Array<{ uid: number; idStr: string; token: string }> = []
      for (const idStr of ids) {
        if (picked.length >= 2) break
        const uid = Number.parseInt(idStr, 10)
        if (!Number.isInteger(uid) || picked.some((entry) => entry.uid === uid)) continue
        const metaKey = `${metaPrefix}${uid}`
        const meta = await this.redis.hgetall(metaKey)
        if (!meta.tier) {
          await this.redis.lrem(key, 0, idStr)
          continue
        }
        const elapsed = Date.now() - Number.parseInt(meta.enqueuedAt || '0', 10)
        if (elapsed > QUEUE_STALE_MS) {
          await this.redis.lrem(key, 0, idStr)
          await this.redis.del(metaKey)
          continue
        }
        if (!isUserConnected(this.userClients, uid) && elapsed > QUEUE_CONNECT_GRACE_MS) {
          await this.redis.lrem(key, 0, idStr)
          await this.redis.del(metaKey)
          continue
        }
        if (!isUserConnected(this.userClients, uid)) continue
        const token = uuidv4()
        if (!(await this.claimQueueUser(metaKey, token))) continue
        picked.push({ uid, idStr, token })
      }
      if (picked.length >= 2) {
        const [a, b] = picked
        if (
          !isUserConnected(this.userClients, a.uid) ||
          !isUserConnected(this.userClients, b.uid)
        ) {
          await this.releaseQueueUser(`${metaPrefix}${a.uid}`, a.token)
          await this.releaseQueueUser(`${metaPrefix}${b.uid}`, b.token)
          return
        }
        try {
          await this.setupMatch(a.uid, b.uid, mode)
          await this.redis.lrem(key, 0, a.idStr)
          await this.redis.lrem(key, 0, b.idStr)
          await this.redis.del(`${metaPrefix}${a.uid}`, `${metaPrefix}${b.uid}`)
        } catch (error) {
          this.logger.warn(`setupMatch failed: ${(error as Error).message}`)
          await this.releaseQueueUser(`${metaPrefix}${a.uid}`, a.token)
          await this.releaseQueueUser(`${metaPrefix}${b.uid}`, b.token)
        }
        return
      }
      if (picked.length === 1) {
        const entry = picked[0]
        const metaKey = `${metaPrefix}${entry.uid}`
        const meta = await this.redis.hgetall(metaKey)
        if (Date.now() >= resolveAiFillAt(meta, mode, 2)) {
          if (!isUserConnected(this.userClients, entry.uid)) {
            await this.redis.lrem(key, 0, entry.idStr)
            await this.redis.del(metaKey)
            return
          }
          try {
            const waitSec = Math.max(0, Math.round((Date.now() - Number.parseInt(meta.enqueuedAt || '0', 10)) / 1000))
            this.logger.log(`AI fill 1v1 user=${entry.uid} mode=${mode} wait=${waitSec}s`)
            await this.setupMatchWithAi(entry.uid, mode)
            await this.redis.lrem(key, 0, entry.idStr)
            await this.redis.del(metaKey)
          } catch (error) {
            this.logger.warn(`setupMatchWithAi failed: ${(error as Error).message}`)
            await this.releaseQueueUser(metaKey, entry.token)
          }
        } else {
          await this.releaseQueueUser(metaKey, entry.token)
        }
        return
      }
      // 没有可 claim 的用户，或其他用户正在被 claim，保持队列不变。
      for (const entry of picked) {
        await this.releaseQueueUser(`${metaPrefix}${entry.uid}`, entry.token)
      }
    } finally {
      await this.releaseQueueLock(lockKey, lockToken)
    }
  }

  private async tryPairQueue4p(tier: number, mode: MatchMode): Promise<void> {
    const lockKey = `match-queue-lock:4p:${mode}:${tier}`
    const lockToken = await this.acquireQueueLock(lockKey)
    if (!lockToken) return
    const key = `match_queue_4p:${mode}:${tier}`
    const metaPrefix = 'match_queue_4p_meta:'
    try {
      const ids = await this.redis.lrange(key, 0, -1)
      const picked: Array<{ uid: number; idStr: string; token: string }> = []
      for (const idStr of ids) {
        if (picked.length >= 4) break
        const uid = Number.parseInt(idStr, 10)
        if (!Number.isInteger(uid) || picked.some((entry) => entry.uid === uid)) continue
        const metaKey = `${metaPrefix}${uid}`
        const meta = await this.redis.hgetall(metaKey)
        if (!meta.tier) {
          await this.redis.lrem(key, 0, idStr)
          continue
        }
        const elapsed = Date.now() - Number.parseInt(meta.enqueuedAt || '0', 10)
        if (elapsed > QUEUE_STALE_MS) {
          await this.redis.lrem(key, 0, idStr)
          await this.redis.del(metaKey)
          continue
        }
        if (!isUserConnected(this.userClients, uid) && elapsed > QUEUE_CONNECT_GRACE_MS) {
          await this.redis.lrem(key, 0, idStr)
          await this.redis.del(metaKey)
          continue
        }
        if (!isUserConnected(this.userClients, uid)) continue
        const token = uuidv4()
        if (!(await this.claimQueueUser(metaKey, token))) continue
        picked.push({ uid, idStr, token })
      }
      if (picked.length >= 4) {
        const userIds = picked.map((entry) => entry.uid)
        if (!userIds.every((uid) => isUserConnected(this.userClients, uid))) {
          for (const entry of picked) {
            await this.releaseQueueUser(`${metaPrefix}${entry.uid}`, entry.token)
          }
          return
        }
        try {
          await this.setupMatch4p(userIds, undefined, mode)
          for (const entry of picked) await this.redis.lrem(key, 0, entry.idStr)
          for (const entry of picked) await this.redis.del(`${metaPrefix}${entry.uid}`)
        } catch (error) {
          this.logger.warn(`setupMatch4p failed: ${(error as Error).message}`)
          for (const entry of picked) {
            await this.releaseQueueUser(`${metaPrefix}${entry.uid}`, entry.token)
          }
        }
        return
      }
      if (picked.length === 0) return
      const firstMeta = await this.redis.hgetall(`${metaPrefix}${picked[0].uid}`)
      const fillAt = resolveAiFillAt(firstMeta, mode, 4)
      const fillStaggerMs = Math.max(0, 4 - picked.length - 1) * AI_JOIN_STAGGER_MS
      if (Date.now() < fillAt + fillStaggerMs) {
        for (const entry of picked) {
          await this.releaseQueueUser(`${metaPrefix}${entry.uid}`, entry.token)
        }
        return
      }
      const userIds = picked.map((entry) => entry.uid)
      if (!userIds.every((uid) => isUserConnected(this.userClients, uid))) {
        for (const entry of picked) {
          await this.releaseQueueUser(`${metaPrefix}${entry.uid}`, entry.token)
        }
        return
      }
      const averageTier = await avgTier(this.userRepo, userIds)
      const baseLevel = this.aiService.levelForAvgTier(averageTier)
      const levelOrder = ['L1', 'L2', 'L3', 'L4', 'L5']
      const baseLevelIndex = Math.max(0, levelOrder.indexOf(baseLevel))
      const aiIds: number[] = []
      for (let i = userIds.length; i < 4; i += 1) aiIds.push(this.nextAiId())
      // 4 人局的 AI 不要同一强度：按基础等级上下浮动一级，分数轨迹更自然。
      const aiLevels = new Map(
        aiIds.map((id, index) => {
          const offset = aiIds.length <= 1
            ? 0
            : aiIds.length === 2
              ? (index === 0 ? -1 : 1)
              : index - 1
          return [
            id,
            levelOrder[
              Math.min(
                levelOrder.length - 1,
                Math.max(0, baseLevelIndex + offset),
              )
            ],
          ]
        }),
      )
      try {
        const waitSec = Math.max(0, Math.round((Date.now() - Number.parseInt(firstMeta.enqueuedAt || '0', 10)) / 1000))
        this.logger.log(`AI fill 4p mode=${mode} humans=${userIds.length} wait=${waitSec}s`)
        await this.setupMatch4p(
          [...userIds, ...aiIds],
          aiLevels,
          mode,
        )
        for (const entry of picked) await this.redis.lrem(key, 0, entry.idStr)
        for (const entry of picked) await this.redis.del(`${metaPrefix}${entry.uid}`)
      } catch (error) {
        this.logger.warn(`setupMatch4p AI fill failed: ${(error as Error).message}`)
        for (const entry of picked) {
          await this.releaseQueueUser(`${metaPrefix}${entry.uid}`, entry.token)
        }
      }
    } finally {
      await this.releaseQueueLock(lockKey, lockToken)
    }
  }

  private nextAiId(): number { return this.aiIdSeq-- }

  // ===== 对局生命周期 =====

  private async setupMatch(userIdA: number, userIdB: number, mode: MatchMode): Promise<void> {
    if (!isUserConnected(this.userClients, userIdA) || !isUserConnected(this.userClients, userIdB)) {
      throw new Error('player offline before match setup')
    }
    const gridEntity = await this.gridPoolService.acquire('standard')
    if (!gridEntity) throw new NotFoundException('暂无可用网格')
    const matchId = uuidv4()
    const sessionA = await this.gameService.createSessionFromGrid(gridEntity, userIdA, MATCH_DURATION, matchId)
    const sessionB = await this.gameService.createSessionFromGrid(gridEntity, userIdB, MATCH_DURATION, matchId)
    await this.matchRepo.save(this.matchRepo.create({ id: matchId, type: 'pvp_1v1', mode, gridSeed: sessionA.gridSeed, grid: gridEntity.grid, targetWords: gridEntity.targetWords, status: 'ongoing', winnerId: null, endedAt: null }))
    if (!isUserConnected(this.userClients, userIdA) || !isUserConnected(this.userClients, userIdB)) {
      await this.matchRepo.update(
        { id: matchId },
        { status: 'error', endedAt: new Date() },
      )
      throw new Error('player disconnected before match room creation')
    }
    await this.redis.hset(`match_session:${sessionA.matchSessionId}`, { pvpType: 'pvp_1v1', matchMode: mode })
    await this.redis.hset(`match_session:${sessionB.matchSessionId}`, { pvpType: 'pvp_1v1', matchMode: mode })
    const room: MatchRoom = {
      matchId, type: 'pvp_1v1', mode, grid: gridEntity.grid, size: gridEntity.size, duration: MATCH_DURATION,
      players: new Map([[userIdA, { sid: sessionA.matchSessionId, clientConnected: true, isAi: false }], [userIdB, { sid: sessionB.matchSessionId, clientConnected: true, isAi: false }]]),
      status: 'countdown', remainingSec: MATCH_DURATION + COUNTDOWN_SEC, lastScores: new Map([[userIdA, 0], [userIdB, 0]]), aiTimers: new Map(), aiPools: new Map(), aiIndices: new Map(),
    }
    this.rooms.set(matchId, room)
    this.playerMatch.set(userIdA, matchId); this.playerMatch.set(userIdB, matchId)
    this.logger.log(`Match ${matchId}: user ${userIdA} vs ${userIdB}`)
    const [userA, userB] = await Promise.all([this.userRepo.findOne({ where: { id: userIdA } }), this.userRepo.findOne({ where: { id: userIdB } })])
    const playerA = room.players.get(userIdA)
    const playerB = room.players.get(userIdB)
    if (playerA) {
      playerA.nickname = userA?.nickname ?? undefined
      playerA.rankTier = userA?.rankTier ?? 1
    }
    if (playerB) {
      playerB.nickname = userB?.nickname ?? undefined
      playerB.rankTier = userB?.rankTier ?? 1
    }
    this.sendMatchStart(room, userIdA, sessionA.matchSessionId, userB)
    this.sendMatchStart(room, userIdB, sessionB.matchSessionId, userA)
    setTimeout(() => {
      const r = this.rooms.get(matchId); if (!r || r.status !== 'countdown') return
      r.status = 'playing'; r.remainingSec = MATCH_DURATION; r.ticker = setInterval(() => void this.tick(matchId), 1000)
    }, COUNTDOWN_SEC * 1000)
  }

  private async setupMatchWithAi(userId: number, mode: MatchMode): Promise<void> {
    if (!isUserConnected(this.userClients, userId)) {
      throw new Error('player offline before AI match setup')
    }
    const user = await this.userRepo.findOne({ where: { id: userId } })
    const tier = Math.min(Math.max(user?.rankTier ?? 1, 1), 7)
    const aiLevel = this.aiService.levelForAvgTier(tier)
    const aiRankTier = tier
    const aiId = this.nextAiId()
    const gridEntity = await this.gridPoolService.acquire('standard')
    if (!gridEntity) throw new NotFoundException('暂无可用网格')
    const matchId = uuidv4()
    const sessionHuman = await this.gameService.createSessionFromGrid(gridEntity, userId, MATCH_DURATION, matchId)
    const sessionAi = await this.gameService.createSessionFromGrid(gridEntity, aiId, MATCH_DURATION, matchId)
    await this.redis.hset(`match_session:${sessionHuman.matchSessionId}`, { pvpType: 'pvp_1v1', matchMode: mode })
    await this.redis.hset(`match_session:${sessionAi.matchSessionId}`, { isAi: '1', aiLevel, pvpType: 'pvp_1v1', matchMode: mode })
    await this.matchRepo.save(this.matchRepo.create({ id: matchId, type: 'pvp_1v1', mode, gridSeed: sessionHuman.gridSeed, grid: gridEntity.grid, targetWords: gridEntity.targetWords, status: 'ongoing', winnerId: null, endedAt: null }))
    if (!isUserConnected(this.userClients, userId)) {
      await this.matchRepo.update(
        { id: matchId },
        { status: 'error', endedAt: new Date() },
      )
      throw new Error('player disconnected before AI match room creation')
    }
    const potentialWithRarity = JSON.parse(await this.redis.hget(`match_session:${sessionHuman.matchSessionId}`, 'potentialWordsWithRarity') ?? '[]') as Array<{ word: string; rarity: string; length: number }>
    const pool = this.aiService.buildCandidatePool(potentialWithRarity, aiLevel)
    const room: MatchRoom = {
      matchId, type: 'pvp_1v1', mode, grid: gridEntity.grid, size: gridEntity.size, duration: MATCH_DURATION,
      players: new Map([[userId, { sid: sessionHuman.matchSessionId, clientConnected: true, isAi: false }], [aiId, { sid: sessionAi.matchSessionId, clientConnected: true, isAi: true, aiLevel, rankTier: aiRankTier }]]),
      status: 'countdown', remainingSec: MATCH_DURATION + COUNTDOWN_SEC, lastScores: new Map([[userId, 0], [aiId, 0]]), aiTimers: new Map(), aiPools: new Map([[aiId, pool]]), aiIndices: new Map([[aiId, 0]]),
    }
    this.rooms.set(matchId, room); this.playerMatch.set(userId, matchId)
    this.logger.log(`Match ${matchId}: user ${userId} vs AI ${aiId} ${aiLevel}`)
    this.sendMatchStart(room, userId, sessionHuman.matchSessionId, null, aiId)
    setTimeout(() => {
      const r = this.rooms.get(matchId); if (!r || r.status !== 'countdown') return
      r.status = 'playing'; r.remainingSec = MATCH_DURATION; r.ticker = setInterval(() => void this.tick(matchId), 1000)
      startAiDriving({ redis: this.redis, aiService: this.aiService, logger: this.logger, send: this.sendToUser }, r, aiId)
    }, COUNTDOWN_SEC * 1000)
  }

  private async setupMatch4p(userIds: number[], aiLevelMap?: Map<number, string>, mode: MatchMode = 'casual'): Promise<void> {
    if (!userIds.every((uid) => isUserConnected(this.userClients, uid))) {
      throw new Error('player offline before 4p match setup')
    }
    const humanIds = userIds.filter((uid) => uid > 0)
    const humans = humanIds.length > 0
      ? await this.userRepo.find({ where: { id: In(humanIds) } })
      : []
    const humanMap = new Map(humans.map((user) => [Number(user.id), user]))
    const gridEntity = await this.gridPoolService.acquire('standard')
    if (!gridEntity) throw new NotFoundException('暂无可用网格')
    const matchId = uuidv4()
    const sessions: Array<{ userId: number; sid: string }> = []
    for (const uid of userIds) {
      const s = await this.gameService.createSessionFromGrid(gridEntity, uid, MATCH_DURATION, matchId)
      if (uid < 0) {
        const lvl = aiLevelMap?.get(uid) ?? 'L3'
        await this.redis.hset(`match_session:${s.matchSessionId}`, { isAi: '1', aiLevel: lvl, pvpType: 'pvp_4p', matchMode: mode })
      } else {
        await this.redis.hset(`match_session:${s.matchSessionId}`, { pvpType: 'pvp_4p', matchMode: mode })
      }
      sessions.push({ userId: uid, sid: s.matchSessionId })
    }
    await this.matchRepo.save(this.matchRepo.create({ id: matchId, type: 'pvp_4p', mode, gridSeed: gridEntity.id, grid: gridEntity.grid, targetWords: gridEntity.targetWords, status: 'ongoing', winnerId: null, endedAt: null }))
    if (!userIds.every((uid) => isUserConnected(this.userClients, uid))) {
      await this.matchRepo.update(
        { id: matchId },
        { status: 'error', endedAt: new Date() },
      )
      throw new Error('player disconnected before 4p match room creation')
    }
    const players = new Map<number, RoomPlayer>()
    const lastScores = new Map<number, number>()
    const aiPools = new Map<number, Array<{ word: string; rarity: string; length: number; score: number }>>()
    const aiIndices = new Map<number, number>()
    const humanTiers = [...humanMap.values()].map((user) => Math.min(Math.max(user.rankTier ?? 1, 1), 7))
    const baseTier = humanTiers.length > 0
      ? Math.round(humanTiers.reduce((sum, tier) => sum + tier, 0) / humanTiers.length)
      : 1
    const aiTotal = sessions.filter((entry) => entry.userId < 0).length
    const aiTierOffsets = aiTotal === 1 ? [0] : aiTotal === 2 ? [-1, 1] : [-1, 0, 1]
    let aiIndex = 0
    const samplePotential = JSON.parse(await this.redis.hget(`match_session:${sessions[0].sid}`, 'potentialWordsWithRarity') ?? '[]') as Array<{ word: string; rarity: string; length: number }>
    for (const { userId, sid } of sessions) {
      const isAi = userId < 0
      const lvl = isAi ? (aiLevelMap?.get(userId) ?? 'L3') : undefined
      const human = isAi ? undefined : humanMap.get(userId)
      const aiRankTier = Math.min(
        7,
        Math.max(1, baseTier + (isAi ? aiTierOffsets[aiIndex] ?? 0 : 0)),
      )
      if (isAi) aiIndex += 1
      players.set(userId, {
        sid,
        clientConnected: true,
        isAi,
        aiLevel: lvl,
        nickname: human?.nickname || undefined,
        rankTier: isAi ? aiRankTier : human?.rankTier ?? 1,
      })
      lastScores.set(userId, 0)
      if (isAi && lvl) {
        const pool = this.aiService.buildCandidatePool(samplePotential, lvl)
        aiPools.set(userId, pool); aiIndices.set(userId, 0)
      } else {
        // for human, ensure playerMatch
        this.playerMatch.set(userId, matchId)
      }
    }
    const room: MatchRoom = { matchId, type: 'pvp_4p', mode, grid: gridEntity.grid, size: gridEntity.size, duration: MATCH_DURATION, players, status: 'countdown', remainingSec: MATCH_DURATION + COUNTDOWN_SEC, lastScores, aiTimers: new Map(), aiPools, aiIndices }
    this.rooms.set(matchId, room)
    // if AI-only? not possible (at least 1 human)
    this.logger.log(`Match4p ${matchId}: ${userIds.join(',')}`)
    for (const { userId, sid } of sessions) {
      if (userId < 0) continue
      this.sendMatchStart4p(room, userId, sid)
    }
    setTimeout(() => {
      const r = this.rooms.get(matchId); if (!r || r.status !== 'countdown') return
      r.status = 'playing'; r.remainingSec = MATCH_DURATION; r.ticker = setInterval(() => void this.tick(matchId), 1000)
      for (const uid of userIds) if (uid < 0) startAiDriving({ redis: this.redis, aiService: this.aiService, logger: this.logger, send: this.sendToUser }, r, uid)
    }, COUNTDOWN_SEC * 1000)
  }

  private sendMatchStart(room: MatchRoom, myUserId: number, mySid: string, opponent: UserEntity | null, aiId?: number): void {
    if (aiId !== undefined) {
      const ai = room.players.get(aiId)
      this.broadcastToUser(myUserId, 'match_start', { matchId: room.matchId, mode: room.mode, grid: room.grid, size: room.size, duration: room.duration, mySid, opponent: { nickname: playerDisplayName(aiId, ai), rankTier: ai?.rankTier ?? 1 } })
      return
    }
    this.broadcastToUser(myUserId, 'match_start', { matchId: room.matchId, mode: room.mode, grid: room.grid, size: room.size, duration: room.duration, mySid, opponent: { nickname: opponent?.nickname ?? `玩家${opponent?.id ?? ''}`, rankTier: opponent?.rankTier ?? 1 } })
  }
  private sendMatchStart4p(room: MatchRoom, myUserId: number, mySid: string): void {
    const players = buildBattle4pPlayers(room, myUserId)
    this.broadcastToUser(myUserId, 'match_start_4p', {
      matchId: room.matchId,
      mode: room.mode,
      grid: room.grid,
      size: room.size,
      duration: room.duration,
      mySid,
      players,
    })
  }

  private async tick(matchId: string): Promise<void> {
    const room = this.rooms.get(matchId)
    if (!room || room.status !== 'playing') return
    room.remainingSec--
    await broadcastScores(this.redis, room, this.sendToUser, false)
    if (room.remainingSec <= 0) {
      try {
        if (room.type === 'pvp_4p') await this.finishMatch4p(matchId)
        else await this.finishMatch(matchId)
      } catch (error) {
        this.logger.error(`match ${matchId} settlement failed: ${(error as Error).message}`)
      }
    }
  }

  async broadcastScore(matchId: string): Promise<void> {
    const room = this.rooms.get(matchId)
    if (!room || room.status !== 'playing') return
    await broadcastScores(this.redis, room, this.sendToUser, true)
  }

  // ===== 结算 =====

  private async finishMatch(matchId: string, forfeitUserId?: number, forfeitReason?: 'abandon' | 'disconnect'): Promise<void> {
    const room = this.rooms.get(matchId)
    if (!room || room.status === 'finished') return
    room.status = 'finished'
    if (room.ticker) clearInterval(room.ticker)
    room.ticker = undefined
    for (const t of room.aiTimers.values()) clearTimeout(t)
    room.aiTimers.clear()
    const ids = [...room.players.keys()]
    const [aId, bId] = ids
    const pa = room.players.get(aId)!, pb = room.players.get(bId)!
    const isAiA = aId < 0, isAiB = bId < 0
    let statsA: PlayerStats
    let statsB: PlayerStats
    try {
      const settled = await Promise.all([
        this.settlePlayerWithRetry(pa.sid, aId),
        this.settlePlayerWithRetry(pb.sid, bId),
      ])
      statsA = settled[0]
      statsB = settled[1]
    } catch (error) {
      await this.handleSettlementFailure(matchId, room, ids, error)
      return
    }
    let effectiveWinner: number
    let winnerUserId: number | null
    try {
      const winner = decideWinner(statsA, statsB)
      effectiveWinner = forfeitUserId === undefined ? winner : forfeitUserId === aId ? 2 : forfeitUserId === bId ? 1 : winner
      winnerUserId = effectiveWinner === 0 ? null : effectiveWinner === 1 ? aId : bId
    const winnerForDb = winnerUserId !== null && winnerUserId < 0 ? null : winnerUserId
    const endedAt = new Date()
    const statusUpdate = await this.matchRepo.update(
      { id: matchId, status: 'ongoing' },
      { status: 'finished', winnerId: winnerForDb as unknown as number | null, endedAt },
    )
    if (statusUpdate.affected !== 1) {
      this.logger.warn(`Match ${matchId} already finalized by another worker`)
      return
    }
    const rankA = effectiveWinner === 2 ? 2 : 1
    const rankB = effectiveWinner === 1 ? 2 : 1
    const aiLevelA = pa.aiLevel ?? null, aiLevelB = pb.aiLevel ?? null
    await this.matchPlayerRepo.upsert([
      { matchId, userId: aId, score: statsA.score, rareCount: statsA.rareCount, rank: rankA, sid: pa.sid, isAi: isAiA, aiLevel: aiLevelA },
      { matchId, userId: bId, score: statsB.score, rareCount: statsB.rareCount, rank: rankB, sid: pb.sid, isAi: isAiB, aiLevel: aiLevelB },
    ], ['matchId', 'sid'])
    // 只有 ranked 模式改变段位；casual/AI 兜底不影响排位分。
    if (room.mode === 'ranked') {
      try {
        // AI 使用其展示段位参与结算，避免高段位玩家刷 1 段 AI。
        const oppTierA = isAiB ? (pb.rankTier ?? 1) : (await this.userRepo.findOne({ where: { id: bId } }))?.rankTier ?? 1
        const oppTierB = isAiA ? (pa.rankTier ?? 1) : (await this.userRepo.findOne({ where: { id: aId } }))?.rankTier ?? 1
        if (effectiveWinner === 0) {
          await this.rankService.updateRankAfterMatch(aId, oppTierA, 'draw', statsA.score)
          await this.rankService.updateRankAfterMatch(bId, oppTierB, 'draw', statsB.score)
        } else if (effectiveWinner === 1) {
          await this.rankService.updateRankAfterMatch(aId, oppTierA, 'win', statsA.score)
          await this.rankService.updateRankAfterMatch(bId, oppTierB, 'lose', statsB.score)
        } else {
          await this.rankService.updateRankAfterMatch(aId, oppTierA, 'lose', statsA.score)
          await this.rankService.updateRankAfterMatch(bId, oppTierB, 'win', statsB.score)
        }
        if (effectiveWinner === 0) {
          if (aId > 0) await this.economyService.addCoins(aId, 10)
          if (bId > 0) await this.economyService.addCoins(bId, 10)
        } else {
          const winnerId = effectiveWinner === 1 ? aId : bId
          if (winnerId > 0) await this.economyService.addCoins(winnerId, 50)
        }
      } catch (error) {
        this.logger.warn(`ranked settlement rewards failed for ${matchId}: ${(error as Error).message}`)
      }
    }
    } catch (error) {
      await this.handleSettlementFailure(matchId, room, ids, error)
      return
    }
    const historyEndedAt = new Date()
    const opponentA = playerDisplayName(bId, pb)
    const opponentB = playerDisplayName(aId, pa)
    const modeLabel = room.mode === 'ranked' ? '段位赛' : '休闲'
    const outcomeFor = (side: 1 | 2): 'draw' | 'win' | 'lose' => {
      if (effectiveWinner === 0) return 'draw'
      return effectiveWinner === side ? 'win' : 'lose'
    }
    if (aId > 0) {
      void this.historyService.record({
        userId: aId,
        kind: 'pvp_1v1',
        sourceId: matchId,
        score: statsA.score,
        outcome: outcomeFor(1),
        rank: effectiveWinner === 2 ? 2 : 1,
        foundCount: statsA.foundWords.length,
        endedAt: historyEndedAt,
        summary: {
          title: `1v1 · ${opponentA}`,
          subtitle: modeLabel,
          opponent: { nickname: opponentA, score: statsB.score },
          forfeit: forfeitUserId !== undefined,
          forfeitReason: forfeitReason ?? null,
        },
      })
    }
    if (bId > 0) {
      void this.historyService.record({
        userId: bId,
        kind: 'pvp_1v1',
        sourceId: matchId,
        score: statsB.score,
        outcome: outcomeFor(2),
        rank: effectiveWinner === 1 ? 2 : 1,
        foundCount: statsB.foundWords.length,
        endedAt: historyEndedAt,
        summary: {
          title: `1v1 · ${opponentB}`,
          subtitle: modeLabel,
          opponent: { nickname: opponentB, score: statsA.score },
          forfeit: forfeitUserId !== undefined,
          forfeitReason: forfeitReason ?? null,
        },
      })
    }
    const publicWinnerUserId = winnerUserId === null ? null : publicUserId(winnerUserId)
    const endA = { matchId, winnerUserId: publicWinnerUserId, won: effectiveWinner === 1, forfeit: forfeitUserId !== undefined, forfeitReason: forfeitUserId !== undefined ? forfeitReason : null, opponentForfeit: forfeitUserId === bId, my: statsA, opponent: statsB }
    const endB = { matchId, winnerUserId: publicWinnerUserId, won: effectiveWinner === 2, forfeit: forfeitUserId !== undefined, forfeitReason: forfeitUserId !== undefined ? forfeitReason : null, opponentForfeit: forfeitUserId === aId, my: statsB, opponent: statsA }
    room.lastMatchEnd = endA
    this.broadcastToUser(aId, 'match_end', endA)
    this.broadcastToUser(bId, 'match_end', endB)
    for (const uid of ids) if (uid > 0) this.playerMatch.delete(uid)
    this.rooms.delete(matchId)
    this.logger.log(`Match ${matchId} finished: A=${statsA.score} B=${statsB.score}`)
  }

  private async finishMatch4p(matchId: string, forfeitUserId?: number, forfeitReason?: 'abandon' | 'disconnect'): Promise<void> {
    const room = this.rooms.get(matchId)
    if (!room || room.status === 'finished') return
    room.status = 'finished'
    if (room.ticker) clearInterval(room.ticker)
    room.ticker = undefined
    for (const t of room.aiTimers.values()) clearTimeout(t)
    room.aiTimers.clear()
    const ids = [...room.players.keys()]
    const statsMap = new Map<number, PlayerStats>()
    try {
      await Promise.all(ids.map(async uid => {
        const sid = room.players.get(uid)!.sid
        const s = await this.settlePlayerWithRetry(sid, uid)
        statsMap.set(uid, s)
      }))
    } catch (error) {
      await this.handleSettlementFailure(matchId, room, ids, error)
      return
    }
    // ranking: sort by score -> rare, forfeit user forced last
    let sorted: number[]
    let ranks: Map<number, number>
    let winnerId: number
    try {
      sorted = [...ids].sort((a, b) => {
        if (forfeitUserId !== undefined) {
          if (a === forfeitUserId) return 1
          if (b === forfeitUserId) return -1
        }
        const sa = statsMap.get(a)!, sb = statsMap.get(b)!
        if (sa.score !== sb.score) return sb.score - sa.score
        if (sa.rareCount !== sb.rareCount) return sb.rareCount - sa.rareCount
        return 0
      })
      ranks = new Map<number, number>()
      let previousKey: string | null = null
      let previousRank = 0
      sorted.forEach((uid, index) => {
        const stats = statsMap.get(uid)!
        const key = `${stats.score}:${stats.rareCount}`
        const rank = key === previousKey ? previousRank : index + 1
        ranks.set(uid, rank)
        previousKey = key
        previousRank = rank
      })
      winnerId = sorted[0]
    const winnerForDb = winnerId < 0 ? null : winnerId
    const statusUpdate = await this.matchRepo.update(
      { id: matchId, status: 'ongoing' },
      { status: 'finished', winnerId: winnerForDb as unknown as number | null, endedAt: new Date() },
    )
    if (statusUpdate.affected !== 1) {
      this.logger.warn(`Match4p ${matchId} already finalized by another worker`)
      return
    }
    const rows: MatchPlayerEntity[] = []
    for (const uid of ids) {
      const rp = room.players.get(uid)!
      const st = statsMap.get(uid)!
      rows.push(this.matchPlayerRepo.create({ matchId, userId: uid, score: st.score, rareCount: st.rareCount, rank: ranks.get(uid)!, sid: rp.sid, isAi: uid < 0, aiLevel: rp.aiLevel ?? null } as Partial<MatchPlayerEntity> as MatchPlayerEntity))
    }
    await this.matchPlayerRepo.upsert(rows, ['matchId', 'sid'])
    // 只有 ranked 模式改变段位；4p 以其余真人平均段位作为对手基准。
    if (room.mode === 'ranked') {
      for (const uid of ids) {
        if (uid <= 0) continue
        const opponentIds = ids.filter((other) => other !== uid)
        let tierSum = 0
        for (const opponentId of opponentIds) {
          const opponent = room.players.get(opponentId)
          const tier = opponentId < 0
            ? opponent?.rankTier ?? 1
            : (await this.userRepo.findOne({ where: { id: opponentId } }))?.rankTier ?? 1
          tierSum += tier
        }
        const oppAvg = opponentIds.length > 0 ? Math.round(tierSum / opponentIds.length) : 1
        const r = ranks.get(uid)!
        try {
          if (r === 1) await this.rankService.updateRankAfterMatch(uid, oppAvg, 'win', statsMap.get(uid)?.score ?? 0)
          else await this.rankService.updateRankAfterMatch(uid, oppAvg, 'lose', statsMap.get(uid)?.score ?? 0)
        } catch (error) {
          this.logger.warn(`4p rank update failed for ${uid}: ${(error as Error).message}`)
        }
      }
    }
    for (const uid of ids) {
      if (uid <= 0) continue
      const r = ranks.get(uid)!
      try {
        await this.achievementService.check(uid, 'match_4p', { rank: r })
        await this.economyService.addCoins(uid, r === 1 ? 100 : 20)
      } catch (error) {
        this.logger.warn(`4p reward failed for ${uid}: ${(error as Error).message}`)
      }
    }
    } catch (error) {
      await this.handleSettlementFailure(matchId, room, ids, error)
      return
    }
    const historyRanks = sorted.map((id) => ({
      nickname: playerDisplayName(id, room.players.get(id)),
      score: statsMap.get(id)!.score,
      rank: ranks.get(id)!,
    }))
    const historyEndedAt = new Date()
    void this.historyService.recordMany(
      ids.filter((uid) => uid > 0).map((uid) => ({
        userId: uid,
        kind: 'pvp_4p' as const,
        sourceId: matchId,
        score: statsMap.get(uid)!.score,
        outcome: 'rank' as const,
        rank: ranks.get(uid)!,
        foundCount: statsMap.get(uid)!.foundWords.length,
        endedAt: historyEndedAt,
        summary: {
          title: '4 人混战',
          subtitle: room.mode === 'ranked' ? '段位赛' : '休闲',
          ranks: historyRanks,
          myRank: ranks.get(uid)!,
          forfeit: forfeitUserId !== undefined,
          forfeitReason: forfeitUserId !== undefined ? forfeitReason ?? null : null,
        },
      })),
    )
    // broadcast to each human
    for (const uid of ids) if (uid > 0) {
      const myStats = statsMap.get(uid)!
      const myRank = ranks.get(uid)!
      const allRanks = sorted.map(id => ({ userId: publicUserId(id), nickname: playerDisplayName(id, room.players.get(id)), score: statsMap.get(id)!.score, rareCount: statsMap.get(id)!.rareCount, rank: ranks.get(id)! }))
      this.broadcastToUser(uid, 'match_end_4p', { matchId, myRank, won: myRank === 1, forfeit: forfeitUserId === uid, forfeitReason: forfeitUserId === uid ? forfeitReason : null, my: myStats, ranks: allRanks, winnerUserId: publicUserId(winnerId) })
    }
    for (const uid of ids) if (uid > 0) this.playerMatch.delete(uid)
    this.rooms.delete(matchId)
    this.logger.log(`Match4p ${matchId} finished ranks ${sorted.join(',')}`)
  }

  private async handleSettlementFailure(
    matchId: string,
    room: MatchRoom,
    userIds: number[],
    error: unknown,
  ): Promise<void> {
    this.logger.error(
      `Match ${matchId} settlement failed: ${(error as Error).message}`,
    )
    try {
      await this.matchRepo.update(
        { id: matchId },
        { status: 'error', endedAt: new Date() },
      )
    } catch (updateError) {
      this.logger.error(
        `Match ${matchId} failure status update failed: ${(updateError as Error).message}`,
      )
    }
    for (const userId of userIds) {
      this.broadcastToUser(userId, 'match_error', {
        matchId,
        message: '对局结算失败，请返回大厅重试',
      })
      if (userId > 0) this.playerMatch.delete(userId)
    }
    if (room.ticker) clearInterval(room.ticker)
    for (const timer of room.aiTimers.values()) clearTimeout(timer)
    room.aiTimers.clear()
    for (const player of room.players.values()) {
      if (player.disconnectTimer) clearTimeout(player.disconnectTimer)
    }
    this.rooms.delete(matchId)
  }

  private async settlePlayerWithRetry(
    sid: string,
    userId: number,
  ): Promise<PlayerStats> {
    let lastError: unknown = new Error('对局结算失败')
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await this.settlePlayer(sid, userId)
      } catch (error) {
        lastError = error
        this.logger.warn(
          `settle player ${sid} failed (attempt ${attempt + 1}/3): ${(error as Error).message}`,
        )
        if (attempt < 2) {
          await new Promise<void>((resolve) => setTimeout(resolve, 100 * (attempt + 1)))
        }
      }
    }
    throw lastError instanceof Error ? lastError : new Error('对局结算失败')
  }

  private async settlePlayer(sid: string, userId: number): Promise<PlayerStats> {
    const isAi = await this.redis.hget(`match_session:${sid}`, 'isAi')
    if (isAi === '1') {
      const sess = await this.redis.hgetall(`match_session:${sid}`)
      const score = parseInt(sess.score || '0', 10)
      const foundWords = await this.redis.smembers(`match_session:${sid}:found`)
      const rarityEntries = sess.potentialWordsWithRarity
        ? (JSON.parse(sess.potentialWordsWithRarity) as Array<{ word: string; rarity: string }>)
        : []
      const rarityMap = new Map(rarityEntries.map((entry) => [entry.word, entry.rarity]))
      const rareCount = foundWords.filter((word) => {
        const rarity = rarityMap.get(word)
        return rarity === 'idiom' || rarity === 'rare'
      }).length
      return { score, rareCount, foundWords: [] }
    }
    const res = await this.gameService.endGame(userId, sid)
    const rareCount = res.foundWords.filter(
      (word) => word.rarity === 'idiom' || word.rarity === 'rare',
    ).length
    return {
      score: res.score,
      rareCount,
      foundWords: res.foundWords,
    }
  }

  // ===== 断线重连 =====

  handleDisconnect(userId: number): void {
    const matchId = this.playerMatch.get(userId)
    if (!matchId) {
      // 给短暂断线重连留宽限；仍未回来再清理排队，避免弱网抖动丢队列。
      const timer = setTimeout(() => {
        if (isUserConnected(this.userClients, userId) || this.playerMatch.has(userId)) return
        void this.cancelQueue(userId).catch((error: unknown) => {
          this.logger.error(
            `cancelQueue failed for user ${userId}: ${(error as Error).message}`,
          )
        })
        void this.cancelQueue4p(userId).catch((error: unknown) => {
          this.logger.error(
            `cancelQueue4p failed for user ${userId}: ${(error as Error).message}`,
          )
        })
      }, QUEUE_CONNECT_GRACE_MS)
      timer.unref()
      return
    }
    const room = this.rooms.get(matchId)
    if (!room || room.status === 'finished') return
    const player = room.players.get(userId)
    if (!player || player.isAi) return
    player.clientConnected = false
    player.disconnectTimer = setTimeout(() => {
      const r = this.rooms.get(matchId)
      const p = r?.players.get(userId)
      if (r && p && !p.clientConnected && r.status !== 'finished') {
        this.logger.warn(`Match ${matchId}: user ${userId} disconnected > ${DISCONNECT_GRACE_MS}ms, forfeit`)
        if (r.type === 'pvp_4p') {
          void this.finishMatch4p(matchId, userId, 'disconnect').catch((error: unknown) => {
            this.logger.error(`match ${matchId} settlement failed: ${(error as Error).message}`)
          })
        } else {
          void this.finishMatch(matchId, userId, 'disconnect').catch((error: unknown) => {
            this.logger.error(`match ${matchId} settlement failed: ${(error as Error).message}`)
          })
        }
      }
    }, DISCONNECT_GRACE_MS)
  }

  async handleJoin(userId: number, matchId: string): Promise<void> {
    const room = this.rooms.get(matchId)
    if (!room) return
    const player = room.players.get(userId)
    if (!player) return
    player.clientConnected = true
    if (player.disconnectTimer) { clearTimeout(player.disconnectTimer); player.disconnectTimer = undefined }
    if (room.status === 'finished' && room.lastMatchEnd) {
      this.broadcastToUser(userId, 'match_end', room.lastMatchEnd as unknown as Record<string, unknown>)
      return
    }
    if (room.type === 'pvp_4p') {
      const myScore = parseInt((await this.redis.hget(`match_session:${player.sid}`, 'score')) || '0', 10)
      this.broadcastToUser(userId, 'match_restore_4p', { matchId, remainingSec: room.remainingSec, myScore, grid: room.grid, size: room.size, mySid: player.sid })
      return
    }
    const opponentId = [...room.players.keys()].find(id => id !== userId)!
    const isAiOpp = opponentId < 0
    let opponent: UserEntity | null = null
    if (!isAiOpp) opponent = await this.userRepo.findOne({ where: { id: opponentId } })
    const session = await this.redis.hgetall(`match_session:${player.sid}`)
    const myScore = parseInt(session.score || '0', 10)
    const oppSid = room.players.get(opponentId)!.sid
    const oppSession = await this.redis.hgetall(`match_session:${oppSid}`)
    const oppScore = parseInt(oppSession.score || '0', 10)
    const oppPlayer = room.players.get(opponentId)!
    this.broadcastToUser(userId, 'match_restore', { matchId, remainingSec: room.remainingSec, myScore, opponentScore: oppScore, grid: room.grid, size: room.size, mySid: player.sid, opponent: { nickname: isAiOpp ? playerDisplayName(opponentId, oppPlayer) : opponent?.nickname ?? `玩家${opponentId}`, rankTier: isAiOpp ? oppPlayer.rankTier ?? 1 : opponent?.rankTier ?? 1 } })
  }

  private leaveMatch(userId: number, matchId: string): void {
    this.playerMatch.delete(userId)
    const room = this.rooms.get(matchId)
    if (room) room.players.delete(userId)
  }

  // ===== AI 驱动 =====
}
