import { describe, expect, it } from '@jest/globals'
import { aiDisplayName, playerDisplayName } from './match.presenter'

describe('match.presenter：玩家/AI 展示名', () => {
  it('AI 名称按等级中文化', () => {
    expect(aiDisplayName('L1')).toBe('AI·新手')
    expect(aiDisplayName('L2')).toBe('AI·书虫')
    expect(aiDisplayName('L5')).toBe('AI·鸿儒')
    expect(aiDisplayName('unknown')).toBe('AI·陪练')
    expect(aiDisplayName(undefined)).toBe('AI·陪练')
  })

  it('4 人局 AI 追加甲乙丙丁，避免同名', () => {
    const names = [-1, -2, -3, -4].map((uid) =>
      playerDisplayName(uid, { aiLevel: 'L2' }),
    )
    expect(names).toEqual([
      'AI·书虫甲',
      'AI·书虫乙',
      'AI·书虫丙',
      'AI·书虫丁',
    ])
    expect(new Set(names).size).toBe(4)
  })

  it('真人昵称去空格，空昵称回退玩家 ID', () => {
    expect(playerDisplayName(7, { nickname: '  小明  ' })).toBe('小明')
    expect(playerDisplayName(7, { nickname: '   ' })).toBe('玩家7')
    expect(playerDisplayName(7)).toBe('玩家7')
  })
})
