import type { CellPos, DictWord, GeneratedGrid, Rarity } from './types'
import { DIFFICULTIES } from './types'
import type { Trie } from './trie'
import { computePotential } from './potential'

/**
 * 网格生成器（迁移自迭代1 gridGen.ts，增强：难度配置 + 潜在词池）
 * 对齐迭代2详细设计 §5.3 / GDD §3.2.2
 *
 * 原 Go grid-service 的工作，按"装Docker Go并入Nest.js"决策改用 TS 实现。
 */

/** 高频填充字池 */
const FILLER_CHARS = [
  '的', '了', '是', '在', '有', '人', '这', '中', '大', '为',
  '上', '个', '国', '我', '以', '要', '他', '时', '来', '用',
  '们', '生', '到', '作', '地', '于', '出', '就', '分', '对',
  '成', '会', '可', '主', '发', '年', '动', '同', '工', '能',
  '下', '长', '子', '多', '后', '也', '家', '看', '起', '你',
  '都', '把', '好', '里', '还', '天', '过', '没', '者', '小',
  '道', '说', '前', '得', '然', '外', '本', '开', '比', '但',
  '高', '已', '身', '进', '化', '被', '两', '新', '民', '只',
  '明', '心', '事', '日', '水', '手', '口', '目',
]

const DIRS: ReadonlyArray<readonly [number, number]> = [
  [-1, -1], [-1, 0], [-1, 1],
  [0, -1], [0, 1],
  [1, -1], [1, 0], [1, 1],
]

/** 关卡生成约束：默认不启用，普通每日/对战生成不受影响。 */
export interface GridOptions {
  /** specificWord：目标字必须出现在棋盘上 */
  requiredChar?: string
  /** 至少放几个含目标字的目标词 */
  minCharWords?: number
  /** 至少放几个成语（rarity=idiom） */
  minIdioms?: number
  /** 主题字（软约束：候选词优先含这些字） */
  themeChars?: readonly string[]
  /** 主题标签（软约束） */
  themeTags?: readonly string[]
  /** 词数关：潜在词池至少多少个 */
  minWords?: number
}

function makeEmpty(size: number): (string | null)[][] {
  return Array.from({ length: size }, () =>
    Array.from({ length: size }, () => null),
  )
}

function inBounds(cell: CellPos, size: number): boolean {
  return cell.row >= 0 && cell.row < size && cell.col >= 0 && cell.col < size
}

function cellKey(cell: CellPos): string {
  return `${cell.row},${cell.col}`
}

function shuffle<T>(arr: readonly T[]): T[] {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

function allCells(size: number): CellPos[] {
  const cells: CellPos[] = []
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      cells.push({ row: r, col: c })
    }
  }
  return cells
}

function findPath(grid: (string | null)[][], chars: string[], size: number): CellPos[] | null {
  for (const start of shuffle(allCells(size))) {
    const visited = new Set<string>([cellKey(start)])
    const result = backtrack(grid, chars, 0, start, [start], visited)
    if (result) return result
  }
  return null
}

function backtrack(
  grid: (string | null)[][],
  chars: string[],
  idx: number,
  cell: CellPos,
  path: CellPos[],
  visited: Set<string>,
): CellPos[] | null {
  const ch = chars[idx]
  const existing = grid[cell.row][cell.col]
  if (existing !== null && existing !== ch) return null
  if (idx === chars.length - 1) return path

  for (const [dr, dc] of shuffle(DIRS)) {
    const nb: CellPos = { row: cell.row + dr, col: cell.col + dc }
    if (!inBounds(nb, grid.length)) continue
    if (visited.has(cellKey(nb))) continue
    visited.add(cellKey(nb))
    path.push(nb)
    const r = backtrack(grid, chars, idx + 1, nb, path, visited)
    if (r) return r
    path.pop()
    visited.delete(cellKey(nb))
  }
  return null
}

function placeOnGrid(grid: (string | null)[][], chars: string[], path: CellPos[]): void {
  for (let i = 0; i < chars.length; i++) {
    const { row, col } = path[i]
    if (grid[row][col] === null) grid[row][col] = chars[i]
  }
}

function fillEmpty(grid: (string | null)[][]): void {
  for (let r = 0; r < grid.length; r++) {
    for (let c = 0; c < grid[r].length; c++) {
      if (grid[r][c] === null) {
        grid[r][c] = FILLER_CHARS[Math.floor(Math.random() * FILLER_CHARS.length)]
      }
    }
  }
}

/** 从数组随机取不重复的 count 个元素，避免每轮复制/洗牌 2 万词。 */
function sample<T>(items: readonly T[], count: number): T[] {
  if (count <= 0 || items.length === 0) return []
  const target = Math.min(count, items.length)
  const picked = new Set<number>()
  while (picked.size < target) {
    picked.add(Math.floor(Math.random() * items.length))
  }
  return [...picked].map((index) => items[index])
}

/** 按难度选候选词：先满足指定字/成语/主题硬约束，再用通用词补足。 */
function pickCandidates(
  pools: CandidatePools,
  count: number,
  idiomRatio: number,
  options: GridOptions,
): DictWord[] {
  const picked: DictWord[] = []
  const seen = new Set<string>()
  const add = (word: DictWord): void => {
    if (picked.length >= count || seen.has(word.word)) return
    seen.add(word.word)
    picked.push(word)
  }
  const addMany = (words: readonly DictWord[]): void => {
    for (const word of words) add(word)
  }

  if (options.requiredChar) {
    addMany(sample(pools.char, Math.min(options.minCharWords ?? 0, count)))
  }
  const minIdioms = options.minIdioms ?? 0
  if (pools.theme.length > 0) {
    // 主题词先放，但给成语配额留位置（典故章节的主题词大多本身就是成语）。
    const available = Math.max(0, count - picked.length - minIdioms)
    const themeQuota = Math.min(
      available,
      pools.theme.length >= count * 5 ? count : Math.floor(count / 2),
    )
    addMany(sample(pools.theme, themeQuota))
  }
  if (minIdioms > 0) {
    addMany(sample(pools.idioms, Math.min(minIdioms, count - picked.length)))
  }

  const remaining = count - picked.length
  const fourTarget = Math.max(0, Math.round(remaining * idiomRatio))
  addMany(sample(pools.fourChar, fourTarget))
  addMany(sample(pools.short, count - picked.length))
  if (picked.length < count) {
    for (const word of pools.all) {
      if (picked.length >= count) break
      add(word)
    }
  }
  // 有硬约束时保留“约束词优先放置”的顺序；普通生成保持随机。
  return options.requiredChar || (options.minIdioms ?? 0) > 0 || pools.theme.length > 0
    ? picked
    : shuffle(picked)
}

interface CandidatePools {
  all: readonly DictWord[]
  short: readonly DictWord[]
  fourChar: readonly DictWord[]
  idioms: readonly DictWord[]
  theme: readonly DictWord[]
  char: readonly DictWord[]
}

function matchesTheme(
  word: DictWord,
  chars: readonly string[],
  tags: readonly string[],
): boolean {
  if (chars.some((char) => word.word.includes(char))) return true
  return tags.some((tag) => word.tags?.includes(tag) ?? false)
}

function buildPools(
  dictionary: readonly DictWord[],
  options: GridOptions,
): CandidatePools {
  const short = dictionary.filter((w) => w.length <= 3)
  const fourChar = dictionary.filter((w) => w.length === 4)
  const idioms = dictionary.filter((w) => w.rarity === 'idiom')
  const themeChars = options.themeChars ?? []
  const themeTags = options.themeTags ?? []
  const theme =
    themeChars.length === 0 && themeTags.length === 0
      ? []
      : dictionary.filter((w) => matchesTheme(w, themeChars, themeTags))
  let char: readonly DictWord[] = []
  const requiredChar = options.requiredChar
  if (requiredChar) {
    const allWithChar = dictionary.filter((w) => w.word.includes(requiredChar))
    const shortWithChar = allWithChar.filter((w) => w.length <= 3)
    char = shortWithChar.length >= 8 ? shortWithChar : allWithChar
  }
  return { all: dictionary, short, fourChar, idioms, theme, char }
}

/**
 * 单轮生成：保证至少 minTarget 个目标词可连，并满足硬约束。
 * 失败（目标词未放满 / 指定字/成语配额不足 / 词数不足）返回 null。
 */
function tryGenerateOnce(
  size: number,
  minTarget: number,
  candidateCount: number,
  idiomRatio: number,
  pools: CandidatePools,
  rarityMap: ReadonlyMap<string, Rarity>,
  trie: Trie,
  options: GridOptions,
): GeneratedGrid | null {
  const grid = makeEmpty(size)
  const placed: string[] = []
  const candidates = pickCandidates(pools, candidateCount, idiomRatio, options)

  for (const w of candidates) {
    if (placed.length >= candidateCount) break
    const path = findPath(grid, w.chars, size)
    if (path) {
      placeOnGrid(grid, w.chars, path)
      placed.push(w.word)
    }
  }

  if (placed.length < minTarget) return null
  const requiredChar = options.requiredChar
  const minCharWords = options.minCharWords ?? 0
  if (requiredChar && minCharWords > 0) {
    const count = placed.filter((word) => word.includes(requiredChar)).length
    if (count < minCharWords) return null
  }
  const minIdioms = options.minIdioms ?? 0
  if (minIdioms > 0) {
    const count = placed.filter((word) => rarityMap.get(word) === 'idiom').length
    if (count < minIdioms) return null
  }

  fillEmpty(grid)
  const potentialWords = computePotential(
    grid.map((r) => r.map((c) => c as string)),
    trie,
  )
  const potentialSet = new Set(potentialWords)
  // 目标词必须仍然存在于最终网格；否则宁可重试，也不返回不可玩的网格。
  if (
    placed.length === 0 ||
    placed.some((word) => !potentialSet.has(word)) ||
    potentialWords.length < placed.length
  ) {
    return null
  }
  if (options.minWords && potentialWords.length < options.minWords) {
    return null
  }
  return {
    grid: grid.map((r) => r.map((c) => c as string)),
    targetWords: placed,
    potentialCount: potentialWords.length,
    potentialWords,
    size,
  }
}

/**
 * 生成网格并做难度校准（技术债 #5 部分）：
 * 多轮生成，选潜在词池落入 [potentialMin, potentialMax] 区间的网格；
 * 都不落则选最接近区间中值的。填充字组合优化留迭代5。
 */
export function generateGrid(
  difficulty: string,
  dictionary: DictWord[],
  trie: Trie,
  maxRounds = 15,
  options: GridOptions = {},
): GeneratedGrid {
  const cfg = DIFFICULTIES[difficulty] ?? DIFFICULTIES.standard
  const { size, minTarget, candidateCount, idiomRatio, potentialMin, potentialMax } =
    cfg
  const mid = (potentialMin + potentialMax) / 2
  const pools = buildPools(dictionary, options)
  const rarityMap = new Map<string, Rarity>()
  for (const word of dictionary) rarityMap.set(word.word, word.rarity)
  const requiredPlaced =
    (options.minCharWords ?? 0) + (options.minIdioms ?? 0)
  const candidateFloor = requiredPlaced + 2
  const targetFloor = Math.max(minTarget, requiredPlaced)

  let best: GeneratedGrid | null = null
  let bestDist = Infinity

  const rounds = difficulty === 'hard' ? Math.max(maxRounds, 40) : maxRounds
  for (let round = 0; round < rounds; round++) {
    const g = tryGenerateOnce(
      size,
      targetFloor,
      Math.max(candidateCount, candidateFloor),
      idiomRatio,
      pools,
      rarityMap,
      trie,
      options,
    )
    if (!g) continue
    if (g.potentialCount >= potentialMin && g.potentialCount <= potentialMax) {
      return g // 命中区间，直接返回
    }
    const dist = Math.abs(g.potentialCount - mid)
    if (dist < bestDist) {
      bestDist = dist
      best = g
    }
  }

  if (best) return best

  // 兜底 1：放宽 minTarget 再来一轮；硬约束（指定字/成语）不能放宽。
  const relaxed = tryGenerateOnce(
    size,
    Math.max(Math.max(1, minTarget - 1), requiredPlaced),
    Math.max(candidateCount + 4, candidateFloor),
    idiomRatio,
    pools,
    rarityMap,
    trie,
    options,
  )
  if (relaxed) return relaxed

  // 兜底 2：词库扩充后 4 字词/生僻字大增，硬难度放置失败率上升；
  // 逐级降低候选数量与目标数，但指定字/成语配额仍需满足。
  const fallbackPlans = [
    {
      minTarget: Math.max(4, minTarget - 6),
      candidateCount: Math.max(6, candidateCount - 8),
      idiomRatio: Math.min(idiomRatio, 0.25),
    },
    {
      minTarget: Math.max(2, Math.floor(minTarget / 3)),
      candidateCount: Math.max(4, Math.floor(candidateCount / 3)),
      idiomRatio: 0,
    },
  ]
  for (const plan of fallbackPlans) {
    for (let round = 0; round < 20; round++) {
      const g = tryGenerateOnce(
        size,
        Math.max(plan.minTarget, requiredPlaced),
        Math.max(plan.candidateCount, candidateFloor),
        plan.idiomRatio,
        pools,
        rarityMap,
        trie,
        options,
      )
      if (g) return g
    }
  }

  throw new Error('无法生成包含目标词的可玩网格，请检查词库数据')
}
