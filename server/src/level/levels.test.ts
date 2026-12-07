import { describe, it, expect } from '@jest/globals'
import levelsConfig from './levels.json'

interface LevelConfigForTest {
  id: string
  chapter: number
  level: number
  title: string
  size: number
  difficulty: string
  objective: { type: string; target?: number; score?: number; char?: string }
  stars: number[]
  duration: number
  boss?: boolean
  theme?: { chars?: string[]; tags?: string[] }
}

const LEVELS = levelsConfig as LevelConfigForTest[]

function findLevel(id: string): LevelConfigForTest | undefined {
  return LEVELS.find((l) => l.id === id)
}

describe('levels.json config', () => {
  it('LEVELS 包含恰好 6 个章节 {1,2,3,4,5,6}', () => {
    const chapters = new Set(LEVELS.map((l) => l.chapter))
    expect(chapters.size).toBe(6)
    for (const ch of [1, 2, 3, 4, 5, 6]) {
      expect(chapters.has(ch)).toBe(true)
    }
  })

  it('每个章节恰好 5 关', () => {
    for (let ch = 1; ch <= 6; ch++) {
      const levels = LEVELS.filter((l) => l.chapter === ch)
      expect(levels).toHaveLength(5)
      const lvls = new Set(levels.map((l) => l.level))
      expect(lvls.size).toBe(5)
    }
  })

  it('每个章节的 level=5 标记 boss=true', () => {
    for (let ch = 1; ch <= 6; ch++) {
      const boss = LEVELS.find((l) => l.chapter === ch && l.level === 5)
      expect(boss).toBeDefined()
      expect(boss?.boss).toBe(true)
    }
  })

  it('第 6 章关卡 size=6（6x6 高难）', () => {
    const ch6 = LEVELS.filter((l) => l.chapter === 6)
    expect(ch6.length).toBe(5)
    for (const l of ch6) {
      expect(l.size).toBe(6)
    }
  })

  it('1-2: specificWord 大 target=2', () => {
    const lv = findLevel('1-2')
    expect(lv).toBeDefined()
    expect(lv?.objective.type).toBe('specificWord')
    expect(lv?.objective.char).toBe('大')
    expect(lv?.objective.target).toBe(2)
  })

  it('1-5: Boss 词数 5', () => {
    const lv = findLevel('1-5')
    expect(lv).toBeDefined()
    expect(lv?.objective.type).toBe('wordCount')
    expect(lv?.objective.target).toBe(5)
  })

  it('4-5: specificWord 节 target=3', () => {
    const lv = findLevel('4-5')
    expect(lv).toBeDefined()
    expect(lv?.objective.type).toBe('specificWord')
    expect(lv?.objective.char).toBe('节')
    expect(lv?.objective.target).toBe(3)
  })

  it('5-5: idiom target=4', () => {
    const lv = findLevel('5-5')
    expect(lv).toBeDefined()
    expect(lv?.objective.type).toBe('idiom')
    expect(lv?.objective.target).toBe(4)
  })

  it('6-5: score target=75', () => {
    const lv = findLevel('6-5')
    expect(lv).toBeDefined()
    expect(lv?.objective.type).toBe('score')
    expect(lv?.objective.target).toBe(75)
  })

  it('第 1–2 章不设成语/限时目标', () => {
    for (const ch of [1, 2]) {
      const levels = LEVELS.filter((l) => l.chapter === ch)
      expect(levels.some((l) => l.objective.type === 'idiom')).toBe(false)
      expect(levels.some((l) => l.objective.type === 'timeLimit')).toBe(false)
    }
  })

  it('第 3 章引入成语，第 4 章引入限时', () => {
    expect(
      LEVELS.filter((l) => l.chapter === 3).some(
        (l) => l.objective.type === 'idiom',
      ),
    ).toBe(true)
    expect(
      LEVELS.filter((l) => l.chapter === 4).some(
        (l) => l.objective.type === 'timeLimit',
      ),
    ).toBe(true)
  })

  it('第 2–6 章每关都有主题配置', () => {
    for (const ch of [2, 3, 4, 5, 6]) {
      for (const lv of LEVELS.filter((l) => l.chapter === ch)) {
        expect(lv.theme).toBeDefined()
        const hasChars = (lv.theme?.chars?.length ?? 0) > 0
        const hasTags = (lv.theme?.tags?.length ?? 0) > 0
        expect(hasChars || hasTags).toBe(true)
      }
    }
  })

  it('每关 stars 是严格递增的 1★/2★/3★ 阈值', () => {
    for (const lv of LEVELS) {
      expect(lv.stars).toHaveLength(3)
      expect(lv.stars[0]).toBeLessThan(lv.stars[1])
      expect(lv.stars[1]).toBeLessThan(lv.stars[2])
    }
  })

  it('非限时关的 objective.target 与 2★ 阈值一致', () => {
    for (const lv of LEVELS) {
      if (lv.objective.type === 'timeLimit') continue
      expect(lv.objective.target).toBe(lv.stars[1])
    }
  })
})
