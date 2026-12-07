import { describe, it, expect } from '@jest/globals'
import { buildGridOptions, computeCapacity, staminaRefundForStars } from './level-rules'
import type { LevelConfig } from './level-types'
import type { DictWord } from '../grid-gen/types'

const words = new Map<string, DictWord>([
  ['春天', { word: '春天', length: 2, frequency: 1, rarity: 'common', chars: ['春', '天'] }],
  ['大风', { word: '大风', length: 2, frequency: 1, rarity: 'common', chars: ['大', '风'] }],
  ['春暖花开', { word: '春暖花开', length: 4, frequency: 1, rarity: 'idiom', chars: ['春', '暖', '花', '开'] }],
  ['画蛇添足', { word: '画蛇添足', length: 4, frequency: 1, rarity: 'idiom', chars: ['画', '蛇', '添', '足'] }],
])
const lookup = (word: string): DictWord | null => words.get(word) ?? null

function level(overrides: Partial<LevelConfig>): LevelConfig {
  return {
    id: '1-1',
    chapter: 1,
    level: 1,
    title: '测试',
    size: 4,
    difficulty: 'easy',
    objective: { type: 'score', target: 20 },
    stars: [10, 20, 30],
    duration: 90,
    ...overrides,
  }
}

describe('level rules', () => {
  it('指定字关把目标字和保底数量传给生成器', () => {
    const options = buildGridOptions(
      level({
        objective: { type: 'specificWord', char: '春', target: 2 },
        stars: [1, 2, 3],
        capacity: { char: 5 },
        theme: { chars: ['春'] },
      }),
    )
    expect(options.requiredChar).toBe('春')
    expect(options.minCharWords).toBe(5)
    expect(options.themeChars).toEqual(['春'])
  })

  it('成语关/词数关的保底优先用 capacity', () => {
    const idiom = buildGridOptions(
      level({
        objective: { type: 'idiom', target: 4 },
        stars: [2, 4, 5],
        capacity: { idioms: 5 },
        theme: { tags: ['典故'] },
      }),
    )
    expect(idiom.minIdioms).toBe(5)
    expect(idiom.themeTags).toEqual(['典故'])

    const count = buildGridOptions(
      level({
        objective: { type: 'wordCount', target: 3 },
        stars: [2, 3, 5],
      }),
    )
    expect(count.minWords).toBe(5)
  })

  it('只有 3★ 通关返还体力', () => {
    expect(staminaRefundForStars(3)).toBe(1)
    expect(staminaRefundForStars(2)).toBe(0)
    expect(staminaRefundForStars(1)).toBe(0)
    expect(staminaRefundForStars(0)).toBe(0)
  })

  it('按目标类型计算棋盘可达上限', () => {
    const potential = ['春天', '大风', '春暖花开', '画蛇添足', '未知']
    expect(
      computeCapacity(
        { type: 'specificWord', char: '春', target: 2 },
        potential,
        lookup,
      ),
    ).toBe(2)
    expect(
      computeCapacity({ type: 'idiom', target: 2 }, potential, lookup),
    ).toBe(2)
    expect(
      computeCapacity({ type: 'wordCount', target: 4 }, potential, lookup),
    ).toBe(5)
    // 春天 2 + 大风 2 + 春暖花开 25 + 画蛇添足 25 + 未知 fallback common 2
    expect(
      computeCapacity({ type: 'score', target: 20 }, potential, lookup),
    ).toBe(56)
  })
})
