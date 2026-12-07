import type { Battle4pPlayerPayload, MatchRoom, RoomPlayer } from './match.types'

/** 拟人昵称池：不暴露 AI/机器人/段位等身份信息。 */
const AI_NAME_POOL = [
  '清风渡',
  '南巷旧人',
  '半卷诗书',
  '小满',
  '阿禾',
  '拾字人',
  '月下客',
  '林间鹿',
  '一叶知秋',
  '听雨眠',
  '山海',
  '白露',
  '砚台',
  '青衫',
  '折柳',
  '不系舟',
  '云归处',
  '竹里馆',
  '鹿鸣',
  '长安',
  '故人',
  '棋子',
  '灯花',
  '短歌',
  '溪云',
  '墨痕',
  '花椒',
  '晚风',
  '小桥',
  '流水',
  '陈皮',
  '青柠',
]

/**
 * 给客户端展示的 AI 用户 ID：避免用负数暴露“这是机器人”。
 * 固定偏移只是降低显眼度，并非完全不可识别；真实用户 ID 增长到该区间时需要调整。
 */
const AI_PUBLIC_ID_BASE = 1_000_000_000

interface DisplayPlayer {
  nickname?: string
  rankTier?: number
}

export function aiDisplayName(uid: number): string {
  const index = (Math.abs(uid) - 1) % AI_NAME_POOL.length
  return AI_NAME_POOL[index] ?? '字友'
}

export function publicUserId(uid: number): number {
  return uid < 0 ? AI_PUBLIC_ID_BASE + Math.abs(uid) : uid
}

export function playerDisplayName(uid: number, rp?: DisplayPlayer): string {
  if (uid < 0) return aiDisplayName(uid)
  const nickname = rp?.nickname?.trim()
  return nickname || `玩家${uid}`
}

export function buildBattle4pPlayers(
  room: MatchRoom,
  viewerId: number,
): Battle4pPlayerPayload[] {
  return [...room.players.entries()].map(([uid, rp]) => ({
    userId: publicUserId(uid),
    nickname: playerDisplayName(uid, rp),
    rankTier: rp.rankTier ?? 1,
    isMe: uid === viewerId,
  }))
}
