export type MatchMode = 'casual' | 'ranked'

export interface Battle4pPlayerPayload {
  userId: number
  nickname: string
  rankTier: number
  isMe: boolean
}

export interface RoomPlayer {
  sid: string
  clientConnected: boolean
  disconnectTimer?: NodeJS.Timeout
  isAi: boolean
  aiLevel?: string
  nickname?: string
  rankTier?: number
}

export interface MatchRoom {
  matchId: string
  type: 'pvp_1v1' | 'pvp_4p'
  mode: MatchMode
  grid: string[][]
  size: number
  duration: number
  players: Map<number, RoomPlayer>
  status: 'countdown' | 'playing' | 'finished'
  remainingSec: number
  ticker?: NodeJS.Timeout
  lastScores: Map<number, number>
  lastMatchEnd?: unknown
  aiTimers: Map<number, NodeJS.Timeout>
  aiPools: Map<
    number,
    Array<{ word: string; rarity: string; length: number; score: number }>
  >
  aiIndices: Map<number, number>
}

export interface QueueStatusResult {
  status: 'queued' | 'matched' | 'timeout'
  matchId?: string
  elapsedSec?: number
  /** 4 人局凑人进度；1v1 不返回 */
  progress?: { joined: number; total: number }
  grid?: string[][]
  size?: number
  duration?: number
  mySid?: string
  opponent?: { nickname: string; rankTier: number }
  players?: Battle4pPlayerPayload[]
}
