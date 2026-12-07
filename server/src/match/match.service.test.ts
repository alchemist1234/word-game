import { decideWinner } from './match-decision'

interface Stats {
  score: number
  rareCount: number
  foundWords: Array<{ word: string; score: number; rarity: string }>
}

const stats = (score: number, rareCount = 0): Stats => ({
  score,
  rareCount,
  foundWords: [],
})

describe('decideWinner（GDD §4.2.2：分数 → 稀有词数）', () => {
  it('分数高者胜', () => {
    expect(decideWinner(stats(120), stats(100))).toBe(1)
    expect(decideWinner(stats(80), stats(95))).toBe(2)
  })

  it('同分看稀有词数', () => {
    expect(decideWinner(stats(100, 3), stats(100, 1))).toBe(1)
    expect(decideWinner(stats(100, 1), stats(100, 4))).toBe(2)
  })

  it('同分同稀有词数为平局', () => {
    expect(decideWinner(stats(100, 2), stats(100, 2))).toBe(0)
    expect(decideWinner(stats(0), stats(0))).toBe(0)
  })
})
