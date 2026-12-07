import 'reflect-metadata'
import fs from 'node:fs'
import path from 'node:path'
import { AppDataSource } from '../src/database/data-source'
import { DictionaryEntity } from '../src/dictionary/dictionary.entity'
import { generateGrid } from '../src/grid-gen/grid-gen'
import { Trie } from '../src/grid-gen/trie'
import { buildGridOptions, computeCapacity } from '../src/level/level-rules'
import { resolveStarThresholds } from '../src/level/star-thresholds'
import type { LevelConfig } from '../src/level/level-types'
import type { DictWord, Rarity } from '../src/grid-gen/types'
import levelsConfig from '../src/level/levels.json'

interface DictRecord {
  word: string
  length: number
  frequency: number
  rarity: string
  chars: string[]
  tags?: string[]
  meaning?: string | null
}

interface AuditRow {
  level: LevelConfig
  capacityAvg: number
  support2: number
  support3: number
  adjusted: number
  failures: number
}

const LEVELS = levelsConfig as LevelConfig[]

function argNumber(name: string, fallback: number): number {
  const prefix = `--${name}=`
  const found = process.argv.find((arg) => arg.startsWith(prefix))
  if (!found) return fallback
  const value = Number(found.slice(prefix.length))
  return Number.isFinite(value) ? value : fallback
}

function argString(name: string): string | null {
  const prefix = `--${name}=`
  const found = process.argv.find((arg) => arg.startsWith(prefix))
  return found ? found.slice(prefix.length) : null
}

function toDictWord(record: DictRecord): DictWord {
  const chars =
    Array.isArray(record.chars) && record.chars.length > 0
      ? record.chars
      : [...record.word]
  return {
    word: record.word,
    length: record.length,
    frequency: record.frequency,
    rarity: record.rarity as Rarity,
    chars,
    tags: Array.isArray(record.tags) ? record.tags : [],
    meaning: record.meaning ?? undefined,
  }
}

async function loadFromDb(): Promise<DictWord[]> {
  await AppDataSource.initialize()
  try {
    const rows = await AppDataSource.getRepository(DictionaryEntity).find()
    return rows.map((row) =>
      toDictWord({
        word: row.word,
        length: row.length,
        frequency: row.frequency,
        rarity: row.rarity,
        chars: row.chars,
        tags: row.tags,
        meaning: row.meaning,
      }),
    )
  } finally {
    await AppDataSource.destroy()
  }
}

function loadFromJson(file: string): DictWord[] {
  const records = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), file), 'utf8'),
  ) as DictRecord[]
  return records.map(toDictWord)
}

async function loadDictionary(): Promise<DictWord[]> {
  const dictFile = argString('dict')
  if (dictFile) {
    console.log(`词库：${dictFile}`)
    return loadFromJson(dictFile)
  }
  console.log('词库：数据库 dictionary 表（可用 --dict=data/dict-v2.json 离线跑）')
  return loadFromDb()
}

function pct(value: number): string {
  return `${(value * 100).toFixed(1)}%`
}

function main(): Promise<void> {
  return (async () => {
    const samples = Math.max(1, Math.floor(argNumber('samples', 30)))
    const minSupport2 = Math.min(1, Math.max(0, argNumber('min-support2', 0.9)))
    const minSupport3 = Math.min(1, Math.max(0, argNumber('min-support3', 0.4)))
    const levels = LEVELS
    const dictionary = await loadDictionary()
    const trie = new Trie()
    const lookupMap = new Map<string, DictWord>()
    for (const word of dictionary) {
      trie.insert(word.word)
      lookupMap.set(word.word, word)
    }
    const lookup = (word: string): DictWord | null => lookupMap.get(word) ?? null
    console.log(`关卡 ${levels.length} 个，采样 ${samples} 次/关\n`)

    const rows: AuditRow[] = []
    for (const level of levels) {
      const attempts =
        level.objective.type === 'specificWord'
          ? 8
          : level.objective.type === 'idiom'
            ? 4
            : 2
      const options = buildGridOptions(level)
      const capacities: number[] = []
      let support2 = 0
      let support3 = 0
      let adjusted = 0
      let failures = 0
      for (let i = 0; i < samples; i++) {
        let best = 0
        let generated = false
        for (let attempt = 0; attempt < attempts; attempt++) {
          try {
            const grid = generateGrid(
              level.difficulty,
              dictionary,
              trie,
              undefined,
              options,
            )
            generated = true
            best = Math.max(
              best,
              computeCapacity(level.objective, grid.potentialWords, lookup),
            )
          } catch {
            // 单次生成失败按服务端逻辑重试；最终无网格计入 failures。
          }
        }
        const resolved = generated
          ? resolveStarThresholds(level.stars, best)
          : null
        if (!resolved) {
          failures += 1
          continue
        }
        capacities.push(best)
        if (best >= level.stars[1]) support2 += 1
        if (best >= level.stars[2]) support3 += 1
        if (resolved.adjusted) adjusted += 1
      }
      rows.push({
        level,
        capacityAvg:
          capacities.length > 0
            ? capacities.reduce((sum, value) => sum + value, 0) / capacities.length
            : 0,
        support2: support2 / samples,
        support3: support3 / samples,
        adjusted: adjusted / samples,
        failures: failures / samples,
      })
    }

    for (const row of rows) {
      console.log(
        `${row.level.id.padEnd(3)} ${row.level.objective.type.padEnd(11)} ` +
          `2★ ${pct(row.support2).padStart(6)}  3★ ${pct(row.support3).padStart(6)}  ` +
          `3★下调 ${pct(row.adjusted).padStart(6)}  失败 ${pct(row.failures).padStart(6)}  ` +
          `容量均值 ${row.capacityAvg.toFixed(1)}`,
      )
    }

    const failed = rows.filter(
      (row) => row.support2 < minSupport2 || row.support3 < minSupport3,
    )
    if (failed.length > 0) {
      console.error(
        `\n体检失败：${failed.map((row) => row.level.id).join('、')} ` +
          `低于 2★≥${pct(minSupport2)} / 3★≥${pct(minSupport3)}`,
      )
      process.exitCode = 1
      return
    }
    console.log(
      `\n体检通过：全部关卡 2★≥${pct(minSupport2)}、3★≥${pct(minSupport3)}`,
    )
  })()
}

main().catch((error: unknown) => {
  console.error(`关卡体检失败：${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
})
