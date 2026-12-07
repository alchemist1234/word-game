import { describe, expect, it } from 'vitest'
import { foundCellSet, rarityLabel, sortByRarity, sortByScore } from './rarity'

describe('rarity helpers', () => {
  it('sorts known rarities and keeps unknown last', () => {
    const words = [
      { word: '常见', rarity: 'common' },
      { word: '未知', rarity: 'mystery' },
      { word: '成语', rarity: 'idiom' },
      { word: '一般', rarity: 'normal' },
    ]
    expect(sortByRarity(words).map((word) => word.word)).toEqual([
      '成语',
      '一般',
      '常见',
      '未知',
    ])
  })

  it('keeps original order for equal rarity (stable sort)', () => {
    const words = [
      { word: '甲', rarity: 'rare' },
      { word: '乙', rarity: 'rare' },
    ]
    expect(sortByRarity(words).map((word) => word.word)).toEqual(['甲', '乙'])
  })

  it('sorts found words by score descending and keeps equal scores stable', () => {
    const words = [
      { word: '甲', score: 5 },
      { word: '乙', score: 25 },
      { word: '丙', score: 5 },
      { word: '丁', score: 12 },
    ]
    expect(sortByScore(words).map((word) => word.word)).toEqual([
      '乙',
      '丁',
      '甲',
      '丙',
    ])
  })

  it('labels known rarities and falls back to the raw value', () => {
    expect(rarityLabel('idiom')).toBe('成语')
    expect(rarityLabel('mystery')).toBe('mystery')
  })

  it('deduplicates found cells', () => {
    const cells = foundCellSet([
      { cells: [{ row: 0, col: 0 }, { row: 0, col: 1 }] },
      { cells: [{ row: 0, col: 1 }] },
    ])
    expect([...cells].sort()).toEqual(['0,0', '0,1'])
  })
})
