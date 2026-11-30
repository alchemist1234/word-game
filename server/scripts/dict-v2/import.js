#!/usr/bin/env node
'use strict'

/**
 * 词库 v2 导入脚本
 *
 * 1. 读取 data/dict-v2.json（由 scripts/dict-v2/build.js 生成）
 * 2. 生成 CSV + SQL，通过 docker exec psql 导入
 * 3. 默认先备份旧 dictionary 表（dictionary_backup_YYYYMMDD）
 * 4. 递增 Redis 词库版本并广播，让运行中的服务重载并重建网格池
 *
 * 用法：
 *   node scripts/dict-v2/import.js --dry-run     # 只校验/生成文件，不写库
 *   node scripts/dict-v2/import.js               # 备份 + 清空 + 导入 + 广播
 *   node scripts/dict-v2/import.js --no-backup   # 不备份（旧库确认可丢时）
 */

const fs = require('fs')
const path = require('path')
const { execFileSync } = require('child_process')

const DATA_FILE = path.join(__dirname, '../../data/dict-v2.json')
const CACHE_DIR = path.join(__dirname, '../../.dict-cache')
const CSV_FILE = path.join(CACHE_DIR, 'dict-v2-import.csv')
const SQL_FILE = path.join(CACHE_DIR, 'dict-v2-import.sql')

const PG_CONTAINER = process.env.PG_CONTAINER || 'word-game-postgres-1'
const PG_USER = process.env.PG_USER || 'wordgame'
const PG_DB = process.env.PG_DB || 'wordgame'
const REDIS_CONTAINER = process.env.REDIS_CONTAINER || 'word-game-redis-1'

const dryRun = process.argv.includes('--dry-run')
const noBackup = process.argv.includes('--no-backup')

function fail(message) {
  console.error(`✗ ${message}`)
  process.exit(1)
}

function csvField(value) {
  if (value === null || value === undefined) return ''
  return `"${String(value).replace(/"/g, '""')}"`
}

function validate(records) {
  const seen = new Set()
  const errors = []
  for (const [index, record] of records.entries()) {
    const where = `第 ${index + 1} 条（${record && record.word}）`
    if (!record || typeof record.word !== 'string') {
      errors.push(`${where}：缺少 word`)
      continue
    }
    if (!/^[\u4e00-\u9fff]{2,6}$/.test(record.word)) {
      errors.push(`${where}：不是 2-6 字纯中文`)
    }
    if (seen.has(record.word)) errors.push(`${where}：重复`)
    seen.add(record.word)
    if (record.length !== record.word.length) errors.push(`${where}：length 不一致`)
    if (!['common', 'normal', 'rare', 'idiom'].includes(record.rarity)) {
      errors.push(`${where}：rarity 非法`)
    }
    if (!Array.isArray(record.tags)) errors.push(`${where}：tags 不是数组`)
    if (!Array.isArray(record.chars)) errors.push(`${where}：chars 不是数组`)
    if (record.meaning !== null && typeof record.meaning !== 'string') {
      errors.push(`${where}：meaning 类型非法`)
    }
    if (errors.length >= 20) break
  }
  if (errors.length > 0) {
    fail(`数据校验失败：\n${errors.join('\n')}`)
  }
}

function buildCsv(records) {
  const lines = []
  for (const record of records) {
    lines.push(
      [
        csvField(record.word),
        record.length,
        record.frequency,
        csvField(record.rarity),
        csvField(JSON.stringify(record.tags)),
        csvField(JSON.stringify(record.chars)),
        record.meaning === null ? '' : csvField(record.meaning),
      ].join(','),
    )
  }
  return lines.join('\n') + '\n'
}

function main() {
  if (!fs.existsSync(DATA_FILE)) {
    fail(`找不到 ${DATA_FILE}，请先运行 node scripts/dict-v2/build.js`)
  }
  const records = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'))
  console.log(`读取 ${records.length} 条记录`)
  validate(records)

  const meaningCount = records.filter((record) => record.meaning).length
  const tagCount = records.filter((record) => record.tags.length > 0).length
  const idiomCount = records.filter((record) => record.rarity === 'idiom').length
  console.log(
    `校验通过：释义 ${meaningCount}（${((meaningCount / records.length) * 100).toFixed(1)}%），有标签 ${tagCount}，成语 ${idiomCount}`,
  )

  fs.mkdirSync(CACHE_DIR, { recursive: true })
  fs.writeFileSync(CSV_FILE, buildCsv(records))

  const stamp = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '')
  const backupTable = `dictionary_backup_${stamp}`
  const sql = [
    'BEGIN;',
    noBackup
      ? `-- 跳过备份（--no-backup）`
      : `CREATE TABLE ${backupTable} AS TABLE dictionary;`,
    'TRUNCATE dictionary;',
    'COPY dictionary (word, length, frequency, rarity, tags, chars, meaning) FROM STDIN WITH (FORMAT csv);',
    fs.readFileSync(CSV_FILE, 'utf8').trimEnd(),
    '\\.',
    'COMMIT;',
    'ANALYZE dictionary;',
    '',
  ].join('\n')
  fs.writeFileSync(SQL_FILE, sql)

  console.log(`CSV: ${CSV_FILE}`)
  console.log(`SQL: ${SQL_FILE}`)
  console.log(noBackup ? '备份：跳过' : `备份表：${backupTable}`)

  if (dryRun) {
    console.log('--dry-run：不写数据库')
    return
  }

  console.log('导入 PostgreSQL...')
  try {
    execFileSync(
      'docker',
      ['exec', '-i', PG_CONTAINER, 'psql', '-U', PG_USER, '-d', PG_DB, '-v', 'ON_ERROR_STOP=1', '-f', '-'],
      { input: fs.readFileSync(SQL_FILE), stdio: ['pipe', 'inherit', 'inherit'] },
    )
  } catch (error) {
    fail(`psql 导入失败：${error.message}`)
  }

  console.log('校验数据库...')
  const check = execFileSync(
    'docker',
    [
      'exec',
      PG_CONTAINER,
      'psql',
      '-U',
      PG_USER,
      '-d',
      PG_DB,
      '-At',
      '-c',
      "SELECT count(*), count(meaning), count(*) FILTER (WHERE rarity='idiom') FROM dictionary",
    ],
    { encoding: 'utf8' },
  ).trim()
  console.log(`数据库：总数/有释义/成语 = ${check}`)

  console.log('递增词库版本并广播...')
  const version = execFileSync(
    'docker',
    ['exec', REDIS_CONTAINER, 'redis-cli', 'INCR', 'dictionary:version'],
    { encoding: 'utf8' },
  ).trim()
  const message = JSON.stringify({
    version: Number(version),
    origin: `dict-v2-import-${process.pid}`,
    immediatePoolRebuild: true,
  })
  execFileSync(
    'docker',
    ['exec', REDIS_CONTAINER, 'redis-cli', 'PUBLISH', 'dictionary:updated', message],
    { stdio: 'ignore' },
  )
  console.log(`已广播 dictionary:version=${version}（服务会自动重载并重建网格池）`)
}

main()
