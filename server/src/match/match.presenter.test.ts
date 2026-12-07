import { describe, expect, it } from '@jest/globals'
import { aiDisplayName, playerDisplayName, publicUserId } from './match.presenter'

describe('match.presenter：玩家/AI 展示名', () => {
  it('AI 使用自然昵称，不暴露机器人身份', () => {
    const names = [-1, -2, -3, -4].map((uid) => aiDisplayName(uid))
    expect(new Set(names).size).toBe(4)
    for (const name of names) {
      expect(name.length).toBeGreaterThanOrEqual(2)
      expect(name.length).toBeLessThanOrEqual(4)
      expect(name).not.toMatch(/AI|机器人|陪练|电脑|玩家\d/)
    }
  })

  it('AI 在 4 人局中展示为普通昵称', () => {
    const names = [-1, -2, -3, -4].map((uid) =>
      playerDisplayName(uid, { rankTier: 3 }),
    )
    expect(names).toEqual([-1, -2, -3, -4].map((uid) => aiDisplayName(uid)))
  })

  it('真人昵称去空格，空昵称回退玩家 ID', () => {
    expect(playerDisplayName(7, { nickname: '  小明  ' })).toBe('小明')
    expect(playerDisplayName(7, { nickname: '   ' })).toBe('玩家7')
    expect(playerDisplayName(7)).toBe('玩家7')
  })

  it('AI 对客户端使用正数公开 ID，避免负数暴露身份', () => {
    expect(publicUserId(-1)).toBeGreaterThan(0)
    expect(publicUserId(-1)).not.toBe(publicUserId(-2))
    expect(publicUserId(7)).toBe(7)
  })
})
