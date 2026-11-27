import type { Battle4pPlayerPayload, MatchRoom, RoomPlayer } from './match.types'

export function playerDisplayName(uid: number, rp?: RoomPlayer): string {
  if (uid < 0) return rp?.aiLevel ? `AI-${rp.aiLevel}` : 'AI'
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
