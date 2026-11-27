import type { PokedexResponse } from '../api'

/** 合并图鉴分页结果：按词去重，分组 count 采用服务端全量值。 */
export function mergePokedex(
  current: PokedexResponse | null,
  next: PokedexResponse,
): PokedexResponse {
  if (!current) return next
  if (next.groups && current.groups) {
    const groups = new Map(
      current.groups.map((group) => [
        group.key,
        { ...group, words: [...group.words] },
      ]),
    )
    for (const group of next.groups) {
      const existing = groups.get(group.key)
      if (existing) {
        const seen = new Set(existing.words.map((word) => word.word))
        existing.count = group.count
        existing.words.push(
          ...group.words.filter((word) => !seen.has(word.word)),
        )
      } else {
        groups.set(group.key, { ...group, words: [...group.words] })
      }
    }
    return { ...next, words: current.words, groups: [...groups.values()] }
  }
  const seen = new Set(current.words.map((word) => word.word))
  return {
    ...next,
    words: [
      ...current.words,
      ...next.words.filter((word) => !seen.has(word.word)),
    ],
  }
}
