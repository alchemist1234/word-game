import { createHash } from 'crypto'
import levelsJson from '../level/levels.json'
import itemsJson from '../../data/items.json'
import achievementsJson from '../../data/achievements.json'
import aiLevelsJson from '../../data/ai-levels.json'

/**
 * 配置中心命名空间与校验规则（技术设计 §15.2）。
 * 首批只开放 4 个「有运行时消费方」的命名空间，发布即可生效；
 * game_params/daily/seasons/shop 随后续玩法批次接入。
 */
export const CONFIG_NAMESPACES = [
  'levels',
  'items',
  'achievements',
  'ai_levels',
] as const
export type ConfigNamespace = (typeof CONFIG_NAMESPACES)[number]

export type ConfigPayload = Record<string, unknown> | unknown[]

export interface ConfigNamespaceMeta {
  key: ConfigNamespace
  name: string
  description: string
  defaultPayload: () => ConfigPayload
  validate: (payload: unknown) => string[]
}

const LEVEL_SIZES = [4, 5, 6]
const LEVEL_OBJECTIVE_TYPES = [
  'score',
  'idiom',
  'specificWord',
  'timeLimit',
  'wordCount',
]
const LEVEL_DIFFICULTIES = ['easy', 'standard', 'hard']
const LEVEL_THEME_TAGS = new Set([
  '人物',
  '身体',
  '情感',
  '动作',
  '动物',
  '植物',
  '食物',
  '自然',
  '时间',
  '空间',
  '生活',
  '社会',
  '文化',
  '科技',
  '军事',
  '典故',
])
const ITEM_COST_TYPES = ['coins', 'diamonds']
// 与 ItemService.getMode() 的返回值保持一致（无模式标记时为 free）
const ITEM_MODES = ['level', 'daily', 'friend', 'free', 'pvp_1v1', 'pvp_4p']
const ITEM_EFFECTS = ['hint', 'shuffle', 'freeze', 'double', 'peek']
const ACHIEVEMENT_TRIGGERS = [
  'challenge',
  'daily',
  'level_complete',
  'match_4p',
  // 历史触发方式：连击成就已下线，保留白名单以兼容旧发布配置（运行时过滤）
  'maxCombo',
  'pokedex',
  'rank',
  'word_found',
]
const AI_SORTS = ['random', 'idiomFirst', 'scoreDesc']
const RARITIES = ['common', 'normal', 'rare', 'idiom']
const MAX_ERRORS = 50

/** 每种成就触发方式由 AchievementService 读取的必填条件字段 */
const ACHIEVEMENT_CONDITION_FIELDS: Record<
  string,
  Array<[string, 'string' | 'number']>
> = {
  level_complete: [['level', 'string']],
  word_found: [['rarity', 'string']],
  // 历史触发方式：兼容旧发布配置，运行时不再检查该类型成就
  maxCombo: [['minCombo', 'number']],
  pokedex: [['collected', 'number']],
  rank: [['tier', 'number']],
  daily: [['count', 'number']],
  match_4p: [['rank', 'number']],
  challenge: [['count', 'number']],
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function pushError(errors: string[], message: string): void {
  if (errors.length < MAX_ERRORS) errors.push(message)
}

function validateLevels(payload: unknown): string[] {
  const errors: string[] = []
  if (!Array.isArray(payload) || payload.length === 0) {
    return ['levels 必须是非空数组']
  }
  const ids = new Set<string>()
  payload.forEach((raw, index) => {
    const at = `第 ${index + 1} 项`
    if (!isRecord(raw)) {
      pushError(errors, `${at}：必须是对象`)
      return
    }
    if (typeof raw.id !== 'string' || !/^\d+-\d+$/.test(raw.id)) {
      pushError(errors, `${at}：id 需为 "章节-关卡" 格式`)
    } else if (ids.has(raw.id)) {
      pushError(errors, `${at}：id 重复（${raw.id}）`)
    } else {
      ids.add(raw.id)
    }
    if (!isPositiveInt(raw.chapter)) pushError(errors, `${at}：chapter 必须是正整数`)
    if (!isPositiveInt(raw.level)) pushError(errors, `${at}：level 必须是正整数`)
    if (
      typeof raw.id === 'string' &&
      isPositiveInt(raw.chapter) &&
      isPositiveInt(raw.level) &&
      raw.id !== `${raw.chapter}-${raw.level}`
    ) {
      pushError(errors, `${at}：id 必须与 chapter-level 一致（${raw.id}）`)
    }
    if (!isNonEmptyString(raw.title)) pushError(errors, `${at}：title 不能为空`)
    if (!LEVEL_SIZES.includes(raw.size as number)) {
      pushError(errors, `${at}：size 只能是 ${LEVEL_SIZES.join('/')}`)
    }
    if (!LEVEL_DIFFICULTIES.includes(raw.difficulty as string)) {
      pushError(errors, `${at}：difficulty 只能是 ${LEVEL_DIFFICULTIES.join('/')}`)
    }
    const objective = raw.objective
    if (!isRecord(objective) || !LEVEL_OBJECTIVE_TYPES.includes(objective.type as string)) {
      pushError(errors, `${at}：objective.type 不合法`)
    } else if (
      objective.type === 'timeLimit' &&
      !isPositiveInt(objective.score)
    ) {
      pushError(errors, `${at}：timeLimit 目标需要正整数 objective.score`)
    } else if (
      objective.type !== 'timeLimit' &&
      !isPositiveInt(objective.target)
    ) {
      pushError(errors, `${at}：目标需要正整数 objective.target`)
    } else if (
      objective.type === 'specificWord' &&
      !isNonEmptyString(objective.char)
    ) {
      pushError(errors, `${at}：specificWord 目标需要 objective.char`)
    }
    const stars = raw.stars
    if (
      !Array.isArray(stars) ||
      stars.length !== 3 ||
      !stars.every((s) => typeof s === 'number' && Number.isFinite(s) && s > 0) ||
      !(stars[0] < stars[1] && stars[1] < stars[2])
    ) {
      pushError(errors, `${at}：stars 必须是 3 个严格递增的正数`)
    }
    if (!isPositiveInt(raw.duration)) pushError(errors, `${at}：duration 必须是正整数`)
    if (raw.boss !== undefined && typeof raw.boss !== 'boolean') {
      pushError(errors, `${at}：boss 必须是布尔值`)
    }
    if (raw.theme !== undefined) {
      const theme = raw.theme
      if (!isRecord(theme)) {
        pushError(errors, `${at}：theme 必须是对象`)
      } else {
        const chars = theme.chars
        const tags = theme.tags
        if (
          chars !== undefined &&
          (!Array.isArray(chars) ||
            chars.length === 0 ||
            chars.some(
              (char) =>
                typeof char !== 'string' || !/^[一-鿿]$/.test(char),
            ))
        ) {
          pushError(errors, `${at}：theme.chars 必须是单个汉字的非空数组`)
        }
        if (
          tags !== undefined &&
          (!Array.isArray(tags) ||
            tags.length === 0 ||
            tags.some(
              (tag) => typeof tag !== 'string' || !LEVEL_THEME_TAGS.has(tag),
            ))
        ) {
          pushError(errors, `${at}：theme.tags 必须是受控主题标签的非空数组`)
        }
        if (
          (!Array.isArray(chars) || chars.length === 0) &&
          (!Array.isArray(tags) || tags.length === 0)
        ) {
          pushError(errors, `${at}：theme 至少需要 chars 或 tags`)
        }
      }
    }
    if (raw.capacity !== undefined) {
      const capacity = raw.capacity
      if (!isRecord(capacity)) {
        pushError(errors, `${at}：capacity 必须是对象`)
      } else {
        for (const field of ['words', 'idioms', 'char'] as const) {
          if (capacity[field] !== undefined && !isPositiveInt(capacity[field])) {
            pushError(errors, `${at}：capacity.${field} 必须是正整数`)
          }
        }
      }
    }
  })
  return errors
}

function validateItems(payload: unknown): string[] {
  const errors: string[] = []
  if (!Array.isArray(payload) || payload.length === 0) {
    return ['items 必须是非空数组']
  }
  const ids = new Set<string>()
  payload.forEach((raw, index) => {
    const at = `第 ${index + 1} 项`
    if (!isRecord(raw)) {
      pushError(errors, `${at}：必须是对象`)
      return
    }
    if (!isNonEmptyString(raw.id)) pushError(errors, `${at}：id 不能为空`)
    else if (ids.has(raw.id)) pushError(errors, `${at}：id 重复（${raw.id}）`)
    else ids.add(raw.id)
    if (!isNonEmptyString(raw.name)) pushError(errors, `${at}：name 不能为空`)
    if (!isNonEmptyString(raw.desc)) pushError(errors, `${at}：desc 不能为空`)
    if (!ITEM_COST_TYPES.includes(raw.costType as string)) {
      pushError(errors, `${at}：costType 只能是 ${ITEM_COST_TYPES.join('/')}`)
    }
    if (!isPositiveInt(raw.cost)) pushError(errors, `${at}：cost 必须是正整数`)
    if (
      typeof raw.maxPerLevel !== 'number' ||
      !Number.isInteger(raw.maxPerLevel) ||
      raw.maxPerLevel < 0 ||
      raw.maxPerLevel > 99
    ) {
      pushError(errors, `${at}：maxPerLevel 需为 0-99 的整数`)
    }
    const modes = raw.allowedModes
    if (
      !Array.isArray(modes) ||
      modes.length === 0 ||
      !modes.every((m) => typeof m === 'string' && ITEM_MODES.includes(m))
    ) {
      pushError(errors, `${at}：allowedModes 必须是合法模式组成的非空数组`)
    }
    if (!ITEM_EFFECTS.includes(raw.effect as string)) {
      pushError(errors, `${at}：effect 只能是 ${ITEM_EFFECTS.join('/')}`)
    }
    if (raw.params !== undefined) {
      if (!isRecord(raw.params)) {
        pushError(errors, `${at}：params 必须是对象`)
      } else if (
        raw.params.seconds !== undefined &&
        !isPositiveInt(raw.params.seconds)
      ) {
        pushError(errors, `${at}：params.seconds 必须是正整数`)
      }
    }
    if (raw.bossOnly !== undefined && typeof raw.bossOnly !== 'boolean') {
      pushError(errors, `${at}：bossOnly 必须是布尔值`)
    }
  })
  return errors
}

function validateAchievements(payload: unknown): string[] {
  const errors: string[] = []
  if (!Array.isArray(payload) || payload.length === 0) {
    return ['achievements 必须是非空数组']
  }
  const ids = new Set<string>()
  payload.forEach((raw, index) => {
    const at = `第 ${index + 1} 项`
    if (!isRecord(raw)) {
      pushError(errors, `${at}：必须是对象`)
      return
    }
    if (!isNonEmptyString(raw.id)) pushError(errors, `${at}：id 不能为空`)
    else if (ids.has(raw.id)) pushError(errors, `${at}：id 重复（${raw.id}）`)
    else ids.add(raw.id)
    if (!isNonEmptyString(raw.name)) pushError(errors, `${at}：name 不能为空`)
    if (!isNonEmptyString(raw.desc)) pushError(errors, `${at}：desc 不能为空`)
    if (!ACHIEVEMENT_TRIGGERS.includes(raw.trigger as string)) {
      pushError(errors, `${at}：trigger 不合法`)
    }
    if (!isRecord(raw.condition)) {
      pushError(errors, `${at}：condition 必须是对象`)
    } else {
      const required = ACHIEVEMENT_CONDITION_FIELDS[raw.trigger as string] ?? []
      for (const [key, kind] of required) {
        const value = raw.condition[key]
        const valid =
          kind === 'string'
            ? isNonEmptyString(value)
            : typeof value === 'number' && Number.isFinite(value)
        if (!valid) {
          pushError(
            errors,
            `${at}：${String(raw.trigger)} 需要 condition.${key}（${kind}）`,
          )
        }
      }
    }
    if (!isRecord(raw.reward)) {
      pushError(errors, `${at}：reward 必须是对象`)
    } else {
      for (const key of Object.keys(raw.reward)) {
        if (key !== 'coins' && key !== 'diamonds') {
          pushError(errors, `${at}：reward.${key} 不是受支持的奖励字段`)
        }
      }
      for (const key of ['coins', 'diamonds'] as const) {
        const value = raw.reward[key]
        if (
          value !== undefined &&
          (typeof value !== 'number' || !Number.isInteger(value) || value < 0)
        ) {
          pushError(errors, `${at}：reward.${key} 必须是非负整数`)
        }
      }
    }
  })
  return errors
}

function validateAiLevels(payload: unknown): string[] {
  const errors: string[] = []
  if (!Array.isArray(payload) || payload.length === 0) {
    return ['ai_levels 必须是非空数组']
  }
  const levels = new Set<string>()
  payload.forEach((raw, index) => {
    const at = `第 ${index + 1} 项`
    if (!isRecord(raw)) {
      pushError(errors, `${at}：必须是对象`)
      return
    }
    if (typeof raw.level !== 'string' || !/^L\d+$/.test(raw.level)) {
      pushError(errors, `${at}：level 需为 L1/L2... 形式`)
    } else if (levels.has(raw.level)) {
      pushError(errors, `${at}：level 重复（${raw.level}）`)
    } else {
      levels.add(raw.level)
    }
    if (!isPositiveInt(raw.minLen) || !isPositiveInt(raw.maxLen)) {
      pushError(errors, `${at}：minLen/maxLen 必须是正整数`)
    } else if (raw.minLen > raw.maxLen) {
      pushError(errors, `${at}：minLen 不能大于 maxLen`)
    }
    const rarities = raw.rarities
    if (
      !Array.isArray(rarities) ||
      rarities.length === 0 ||
      !rarities.every((r) => typeof r === 'string' && RARITIES.includes(r))
    ) {
      pushError(errors, `${at}：rarities 必须是合法稀有度数组`)
    }
    if (!AI_SORTS.includes(raw.sort as string)) {
      pushError(errors, `${at}：sort 只能是 ${AI_SORTS.join('/')}`)
    }
    if (!isPositiveInt(raw.intervalMinMs) || !isPositiveInt(raw.intervalMaxMs)) {
      pushError(errors, `${at}：interval 必须是正整数毫秒`)
    } else if (raw.intervalMinMs > raw.intervalMaxMs) {
      pushError(errors, `${at}：intervalMinMs 不能大于 intervalMaxMs`)
    }
    if (raw.missRate !== undefined) {
      if (
        typeof raw.missRate !== 'number' ||
        !Number.isFinite(raw.missRate) ||
        raw.missRate < 0 ||
        raw.missRate > 1
      ) {
        pushError(errors, `${at}：missRate 需在 0-1 之间`)
      }
    }
    if (raw.missRateByRarity !== undefined) {
      if (!isRecord(raw.missRateByRarity)) {
        pushError(errors, `${at}：missRateByRarity 必须是对象`)
      } else {
        for (const [rarity, value] of Object.entries(raw.missRateByRarity)) {
          if (!RARITIES.includes(rarity)) {
            pushError(errors, `${at}：missRateByRarity.${rarity} 不是合法稀有度`)
          } else if (
            typeof value !== 'number' ||
            !Number.isFinite(value) ||
            value < 0 ||
            value > 1
          ) {
            pushError(errors, `${at}：missRateByRarity.${rarity} 需在 0-1 之间`)
          }
        }
      }
    }
  })
  return errors
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

export const CONFIG_NAMESPACE_META: Record<ConfigNamespace, ConfigNamespaceMeta> = {
  levels: {
    key: 'levels',
    name: '关卡',
    description: '章节/关卡目标、星级、时长与 Boss 标记',
    defaultPayload: () => clone(levelsJson) as ConfigPayload,
    validate: validateLevels,
  },
  items: {
    key: 'items',
    name: '道具',
    description: '道具价格、生效模式、次数上限与效果',
    defaultPayload: () => clone(itemsJson) as ConfigPayload,
    validate: validateItems,
  },
  achievements: {
    key: 'achievements',
    name: '成就',
    description: '成就触发条件与奖励',
    defaultPayload: () => clone(achievementsJson) as ConfigPayload,
    validate: validateAchievements,
  },
  ai_levels: {
    key: 'ai_levels',
    name: 'AI 难度',
    description: 'AI 出词范围、间隔与失误率',
    defaultPayload: () => clone(aiLevelsJson) as ConfigPayload,
    validate: validateAiLevels,
  },
}

export function isConfigNamespace(value: unknown): value is ConfigNamespace {
  return (
    typeof value === 'string' &&
    (CONFIG_NAMESPACES as readonly string[]).includes(value)
  )
}

export function validateConfigPayload(
  namespace: ConfigNamespace,
  payload: unknown,
): string[] {
  return CONFIG_NAMESPACE_META[namespace].validate(payload)
}

/** 稳定序列化（键排序）用于 checksum，保证语义相同的配置校验值一致 */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null'
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`
  }
  const record = value as Record<string, unknown>
  const keys = Object.keys(record).sort()
  return `{${keys
    .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
    .join(',')}}`
}

export function configChecksum(payload: unknown): string {
  return createHash('sha256').update(stableStringify(payload)).digest('hex')
}
