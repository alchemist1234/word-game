import type { CellPos, Rarity } from './types'

/** 稀有度展示顺序：成语 > 罕见 > 一般 > 常见。 */
export const RARITY_ORDER: Record<Rarity, number> = {
  idiom: 0,
  rare: 1,
  normal: 2,
  common: 3,
}

export const RARITY_LABEL: Record<Rarity, string> = {
  common: '常见',
  normal: '一般',
  rare: '罕见',
  idiom: '成语',
}

export function rarityLabel(value: string): string {
  return Object.prototype.hasOwnProperty.call(RARITY_LABEL, value)
    ? RARITY_LABEL[value as Rarity]
    : value
}

function rarityRank(value: string): number {
  return Object.prototype.hasOwnProperty.call(RARITY_ORDER, value)
    ? RARITY_ORDER[value as Rarity]
    : 9
}

export function sortByRarity<T extends { rarity: string }>(
  words: readonly T[],
): T[] {
  return [...words].sort(
    (a, b) =>
      rarityRank(a.rarity) - rarityRank(b.rarity),
  )
}

/** 已找到的词按得分从高到低排列（同分保持原顺序）。 */
export function sortByScore<T extends { score: number }>(
  words: readonly T[],
): T[] {
  return [...words].sort((a, b) => b.score - a.score)
}

export function foundCellSet(
  words: ReadonlyArray<{ cells: CellPos[] }>,
): Set<string> {
  const cells = new Set<string>()
  for (const word of words) {
    for (const cell of word.cells) cells.add(`${cell.row},${cell.col}`)
  }
  return cells
}
