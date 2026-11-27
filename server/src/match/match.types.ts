export type MatchMode = 'casual' | 'ranked'

export interface Battle4pPlayerPayload {
  userId: number
  nickname: string
  rankTier: number
  isAi: boolean
  isMe: boolean
  aiLevel?: string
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
  aiCombo: Map<number, number>
}

export interface QueueStatusResult {
  status: 'queued' | 'matched' | 'timeout'
  matchId?: string
  elapsedSec?: number
  grid?: string[][]
  size?: number
  duration?: number
  mySid?: string
  opponent?: { nickname: string; rankTier: number }
  players?: Battle4pPlayerPayload[]
}
