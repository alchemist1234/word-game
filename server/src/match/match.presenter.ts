import type { Battle4pPlayerPayload, MatchRoom, RoomPlayer } from './match.types'

const AI_NAMES: Record<string, string> = {
  L1: 'AI·新手',
  L2: 'AI·书虫',
  L3: 'AI·妙笔',
  L4: 'AI·文心',
  L5: 'AI·鸿儒',
}
const AI_SUFFIXES = ['甲', '乙', '丙', '丁']

interface DisplayPlayer {
  aiLevel?: string
  nickname?: string
}

export function aiDisplayName(level?: string, uid?: number, withSuffix = false): string {
  const base = AI_NAMES[level ?? ''] ?? 'AI·陪练'
  if (!withSuffix || uid === undefined) return base
  const index = (Math.abs(uid) - 1) % AI_SUFFIXES.length
  return `${base}${AI_SUFFIXES[index]}`
}

export function playerDisplayName(uid: number, rp?: DisplayPlayer): string {
  if (uid < 0) return aiDisplayName(rp?.aiLevel, uid, true)
  const nickname = rp?.nickname?.trim()
  return nickname || `玩家${uid}`
}

export function buildBattle4pPlayers(
  room: MatchRoom,
  viewerId: number,
): Battle4pPlayerPayload[] {
  return [...room.players.entries()].map(([uid, rp]) => ({
    userId: uid,
    nickname: playerDisplayName(uid, rp),
    rankTier: rp.rankTier ?? 1,
    isAi: uid < 0,
    isMe: uid === viewerId,
    aiLevel: rp.aiLevel,
  }))
}
