import type { Rarity } from '../grid-gen/types'

export const DEFAULT_PAGE_SIZE = 20
export const MAX_PAGE_SIZE = 100
export const UNKNOWN_RARITY_RANK = 9

export const RARITY_ORDER: Record<Rarity, number> = {
  idiom: 0,
  rare: 1,
  normal: 2,
  common: 3,
}

export const RARITY_VALUES = Object.keys(RARITY_ORDER) as Rarity[]
