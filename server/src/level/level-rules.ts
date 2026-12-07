import { calcScore } from '../game/check'
import type { DictWord, Rarity } from '../grid-gen/types'
import type { GridOptions } from '../grid-gen/grid-gen'
import type { LevelConfig, LevelObjective } from './level-types'

export type DictLookup = (word: string) => DictWord | null

/**
 * 把关卡配置转换成生成器约束：
 * - 指定字/成语的保底数量优先用配置的 capacity，其次用 stars[2] + 1；
 * - 词数关用 stars[2] 作为潜在词池下限；
 * - 主题字/标签只做软过滤，不保证每个词都命中。
 */
export function buildGridOptions(level: LevelConfig): GridOptions {
  const options: GridOptions = {}
  const threeStar = level.stars[2]
  if (level.objective.type === 'specificWord' && level.objective.char) {
    options.requiredChar = level.objective.char
    options.minCharWords = level.capacity?.char ?? threeStar + 1
  }
  if (level.objective.type === 'idiom') {
    options.minIdioms = level.capacity?.idioms ?? threeStar + 1
  }
  if (level.objective.type === 'wordCount') {
    options.minWords = level.capacity?.words ?? threeStar
  }
  if (level.theme?.chars && level.theme.chars.length > 0) {
    options.themeChars = level.theme.chars
  }
  if (level.theme?.tags && level.theme.tags.length > 0) {
    options.themeTags = level.theme.tags
  }
  return options
}

/** 本局棋盘对当前目标的可达上限（用于兑换成星级阈值）。 */
export function computeCapacity(
  objective: LevelObjective,
  potentialWords: readonly string[],
  lookup: DictLookup,
): number {
  switch (objective.type) {
    case 'specificWord':
      return potentialWords.filter((word) =>
        word.includes(objective.char ?? ''),
      ).length
    case 'wordCount':
      return potentialWords.length
    case 'idiom':
      return potentialWords.filter((word) => lookup(word)?.rarity === 'idiom')
        .length
    case 'score':
    case 'timeLimit':
      return potentialWords.reduce((sum, word) => {
        const dict = lookup(word)
        return (
          sum +
          calcScore(
            dict?.length ?? word.length,
            (dict?.rarity ?? 'common') as Rarity,
          )
        )
      }, 0)
    default:
      return 0
  }
}


/** 3★ 通关返还 1 点体力，其余星级不返还。 */
export function staminaRefundForStars(stars: number): number {
  return stars === 3 ? 1 : 0
}
