import type { Logger } from '@nestjs/common'
import type Redis from 'ioredis'
import type { WebSocket } from 'ws'
import { In, type Repository } from 'typeorm'
import type { AiService } from '../ai/ai.service'
import type { UserEntity } from '../user/user.entity'
import { SUBMIT_WORD_SCRIPT } from '../game/redis-scripts'
import { invalidWindowKeys } from '../game/guess-guard'
import { CANCEL_QUEUE_SCRIPT } from './match.redis'
import {
  AI_JOIN_STAGGER_MS,
  MATCH_DURATION,
  QUEUE_STALE_MS,
  SESSION_TTL,
  WS_OPEN,
  resolveAiFillAt,
} from './match.constants'
import { buildBattle4pPlayers, playerDisplayName, publicUserId } from './match.presenter'
import type { MatchMode, MatchRoom, QueueStatusResult } from './match.types'

export function isUserConnected(
  userClients: Map<number, WebSocket>,
  userId: number,
): boolean {
  // AI 玩家没有真实连接，但由房间内部驱动，视为在线。
  if (userId < 0) return true
  const client = userClients.get(userId)
  return !!client && client.readyState === WS_OPEN
}

export async function avgTier(
  userRepo: Repository<UserEntity>,
  userIds: number[],
): Promise<number> {
  if (userIds.length === 0) return 1
  const users = await userRepo.find({ where: { id: In(userIds) } })
  const tierMap = new Map(users.map((user) => [Number(user.id), user.rankTier ?? 1]))
  const sum = userIds.reduce(
    (total, uid) => total + (tierMap.get(uid) ?? 1),
    0,
  )
  return Math.round(sum / userIds.length)
}

export type MatchSender = (
  userId: number,
  event: string,
  data: unknown,
) => void

export function normalizeMode(mode?: string): MatchMode {
  return mode === 'ranked' ? 'ranked' : 'casual'
}

export async function getQueueStatus(
  redis: Redis,
  userRepo: Repository<UserEntity>,
  rooms: Map<string, MatchRoom>,
  playerMatch: Map<number, string>,
  userId: number,
  opts?: { size?: number },
): Promise<QueueStatusResult> {
  const size = opts?.size === 4 ? 4 : 2
  if (size === 4) {
    const meta = await redis.hgetall(`match_queue_4p_meta:${userId}`)
    if (meta.tier) {
      const elapsed = Date.now() - parseInt(meta.enqueuedAt || '0', 10)
      if (elapsed > QUEUE_STALE_MS) {
        const cancelled = await cancelQueue4p(redis, userId)
        return cancelled.cancelled
          ? { status: 'timeout', elapsedSec: Math.floor(elapsed / 1000) }
          : { status: 'queued', elapsedSec: Math.floor(elapsed / 1000) }
      }
      const mode = normalizeMode(meta.mode)
      const queueKey = `match_queue_4p:${mode}:${meta.tier}`
      const queuedIds = await redis.lrange(queueKey, 0, 3)
      const metas = await Promise.all(
        queuedIds.map((id) => redis.hgetall(`match_queue_4p_meta:${id}`)),
      )
      const validMetas = metas.filter((entry) => entry.tier)
      const humans = Math.min(4, validMetas.length)
      const firstMeta = validMetas[0]
      const fillAt = firstMeta ? resolveAiFillAt(firstMeta, mode, 4) : 0
      const now = Date.now()
      const aiJoined = fillAt > 0 && now >= fillAt
        ? Math.min(4 - humans, 1 + Math.floor((now - fillAt) / AI_JOIN_STAGGER_MS))
        : 0
      return {
        status: 'queued',
        elapsedSec: Math.floor(elapsed / 1000),
        progress: { joined: Math.min(4, humans + aiJoined), total: 4 },
      }
    }
  } else {
    const meta = await redis.hgetall(`match_queue_meta:${userId}`)
    if (meta.tier) {
      const elapsed = Date.now() - parseInt(meta.enqueuedAt || '0', 10)
      if (elapsed > QUEUE_STALE_MS) {
        const cancelled = await cancelQueue(redis, userId)
        return cancelled.cancelled
          ? { status: 'timeout', elapsedSec: Math.floor(elapsed / 1000) }
          : { status: 'queued', elapsedSec: Math.floor(elapsed / 1000) }
      }
      return { status: 'queued', elapsedSec: Math.floor(elapsed / 1000) }
    }
  }
  const matchId = playerMatch.get(userId)
  if (matchId) {
    const room = rooms.get(matchId)
    const player = room?.players.get(userId)
    if (room && player) {
      if (room.type === 'pvp_4p') {
        return {
          status: 'matched',
          matchId,
          grid: room.grid,
          size: room.size,
          duration: room.duration,
          mySid: player.sid,
          players: buildBattle4pPlayers(room, userId),
        }
      }
      const opponentId = [...room.players.keys()].find((id) => id !== userId)
      let opponent: UserEntity | null = null
      if (opponentId !== undefined && opponentId > 0) {
        opponent = await userRepo.findOne({ where: { id: opponentId } })
      }
      const oppNickname =
        opponentId !== undefined && opponentId < 0
          ? playerDisplayName(opponentId, room.players.get(opponentId))
          : opponent?.nickname ?? `玩家${opponentId ?? ''}`
      return {
        status: 'matched',
        matchId,
        grid: room.grid,
        size: room.size,
        duration: room.duration,
        mySid: player.sid,
        opponent: {
          nickname: oppNickname,
          rankTier: (opponentId !== undefined ? room.players.get(opponentId)?.rankTier : undefined) ?? opponent?.rankTier ?? 1,
        },
      }
    }
    return { status: 'matched', matchId }
  }
  return { status: 'timeout' }
}

export async function cancelQueue(
  redis: Redis,
  userId: number,
): Promise<{ cancelled: boolean }> {
  const meta = await redis.hgetall(`match_queue_meta:${userId}`)
  if (!meta.tier) return { cancelled: false }
  const mode = normalizeMode(meta.mode)
  const result = Number(
    await redis.eval(
      CANCEL_QUEUE_SCRIPT,
      2,
      `match_queue:${mode}:${meta.tier}`,
      `match_queue_meta:${userId}`,
      userId.toString(),
    ),
  )
  return { cancelled: result === 1 }
}

export async function cancelQueue4p(
  redis: Redis,
  userId: number,
): Promise<{ cancelled: boolean }> {
  const meta = await redis.hgetall(`match_queue_4p_meta:${userId}`)
  if (!meta.tier) return { cancelled: false }
  const mode = normalizeMode(meta.mode)
  const result = Number(
    await redis.eval(
      CANCEL_QUEUE_SCRIPT,
      2,
      `match_queue_4p:${mode}:${meta.tier}`,
      `match_queue_4p_meta:${userId}`,
      userId.toString(),
    ),
  )
  return { cancelled: result === 1 }
}

export async function broadcastScores(
  redis: Redis,
  room: MatchRoom,
  send: MatchSender,
  withDelta: boolean,
): Promise<void> {
  const ids = [...room.players.keys()]
  const pipe = redis.pipeline()
  for (const uid of ids) {
    const sid = room.players.get(uid)!.sid
    pipe.hgetall(`match_session:${sid}`)
  }
  const results = await pipe.exec()
  if (!results) return
  const scores = new Map<number, number>()
  for (let i = 0; i < ids.length; i++) {
    const res = results[i]
    const fallback = room.lastScores.get(ids[i]) ?? 0
    const score =
      res && !res[0]
        ? parseInt((res[1] as Record<string, string>).score || '0', 10)
        : fallback
    scores.set(ids[i], score)
  }
  const deltas = new Map<number, number>()
  for (const uid of ids) {
    const prev = room.lastScores.get(uid) ?? 0
    deltas.set(uid, (scores.get(uid) ?? 0) - prev)
    room.lastScores.set(uid, scores.get(uid) ?? 0)
  }

  if (room.type === 'pvp_4p') {
    for (const uid of ids) {
      if (uid < 0) continue
      const players = ids.map((id) => ({
        userId: publicUserId(id),
        score: scores.get(id) ?? 0,
      }))
      const sorted = [...players].sort((a, b) => b.score - a.score)
      const ranks = sorted.map((player, index) => ({
        ...player,
        rank: index + 1,
      }))
      send(uid, 'match_tick_4p', {
        remainingSec: room.remainingSec,
        myScore: scores.get(uid) ?? 0,
        players,
        ranks,
      })
    }
    if (withDelta) {
      for (const uid of ids) {
        const delta = deltas.get(uid) ?? 0
        if (delta <= 0) continue
        for (const other of ids) {
          if (other !== uid && other > 0) {
            send(other, 'match_opponent_score_4p', {
              userId: publicUserId(uid),
              delta,
              total: scores.get(uid) ?? 0,
            })
          }
        }
      }
    }
    return
  }

  const [aId, bId] = ids
  const scoreA = scores.get(aId) ?? 0
  const scoreB = scores.get(bId) ?? 0
  const deltaA = deltas.get(aId) ?? 0
  const deltaB = deltas.get(bId) ?? 0
  send(aId, 'match_tick', {
    remainingSec: room.remainingSec,
    myScore: scoreA,
    opponentScore: scoreB,
  })
  send(bId, 'match_tick', {
    remainingSec: room.remainingSec,
    myScore: scoreB,
    opponentScore: scoreA,
  })
  if (withDelta) {
    if (deltaB > 0) {
      send(aId, 'match_opponent_score', { delta: deltaB, total: scoreB })
    }
    if (deltaA > 0) {
      send(bId, 'match_opponent_score', { delta: deltaA, total: scoreA })
    }
  }
}

export interface AiDriverDeps {
  redis: Redis
  aiService: AiService
  logger: Pick<Logger, 'warn'>
  send: MatchSender
}

export function startAiDriving(
  deps: AiDriverDeps,
  room: MatchRoom,
  aiId: number,
): void {
  const pool = room.aiPools.get(aiId)
  if (!pool || pool.length === 0) return
  const aiLevel = room.players.get(aiId)?.aiLevel ?? 'L3'
  const nextIndex = room.aiIndices.get(aiId) ?? 0
  const entry = pool[nextIndex % pool.length]
  room.aiIndices.set(aiId, (nextIndex + 1) % pool.length)
  const elapsedSec = MATCH_DURATION - room.remainingSec
  // 首词不要倒计时一结束就立刻出现，给 AI 一点“看棋盘/思考”的随机延迟。
  const initialDelay = elapsedSec <= 1 ? 3000 + Math.floor(Math.random() * 4000) : 0
  const delay = deps.aiService.randomInterval(aiLevel) + initialDelay
  if (deps.aiService.shouldMiss(aiLevel, entry.rarity, elapsedSec)) {
    const timer = setTimeout(
      () => startAiDriving(deps, room, aiId),
      delay,
    )
    room.aiTimers.set(aiId, timer)
    return
  }
  const timer = setTimeout(async () => {
    if (room.status !== 'playing') return
    const sid = room.players.get(aiId)!.sid
    const sessionKey = `match_session:${sid}`
    const foundKey = `${sessionKey}:found`
    if (await deps.redis.sismember(foundKey, entry.word)) {
      startAiDriving(deps, room, aiId)
      return
    }
    let raw: unknown
    try {
      raw = await deps.redis.eval(
        SUBMIT_WORD_SCRIPT,
        4,
        sessionKey,
        foundKey,
        `${sessionKey}:end-lock`,
        invalidWindowKeys(sessionKey).window,
        entry.word,
        entry.score.toString(),
        Date.now().toString(),
        '0',
        '0',
        SESSION_TTL.toString(),
      )
    } catch (error) {
      deps.logger.warn(`AI submit failed for ${sid}: ${(error as Error).message}`)
      startAiDriving(deps, room, aiId)
      return
    }
    const values = Array.isArray(raw) ? raw : []
    const status = String(values[0] ?? '')
    if (status === 'duplicate') {
      startAiDriving(deps, room, aiId)
      return
    }
    if (status !== 'ok') {
      if (['settling', 'settled', 'expired', 'missing'].includes(status)) return
      deps.logger.warn(`AI submit failed for ${sid}: ${status || 'empty response'}`)
      startAiDriving(deps, room, aiId)
      return
    }
    try {
      await broadcastScores(deps.redis, room, deps.send, true)
    } catch (error) {
      deps.logger.warn(
        `AI score broadcast failed for ${sid}: ${(error as Error).message}`,
      )
    }
    startAiDriving(deps, room, aiId)
  }, delay)
  room.aiTimers.set(aiId, timer)
}
