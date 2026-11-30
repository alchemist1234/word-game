#!/usr/bin/env node
'use strict'

/**
 * 词库 v2 构建脚本（离线，不连数据库）
 *
 * 输入（server/.dict-cache/）：
 *   cycb2.tsv        《现代汉语常用词表（第2版）》56,790 条
 *   yiwu.tsv         《义务教育常用词表（草案）》17,079 条（词性/分级/义类）
 *   yiwu_sem.tsv     义务教育词表义类编码表
 *   idiom.json       成语库 30,895 条（中文释义/出处）
 *   ci.json          chinese-xinhua 词语释义（中文，偏古）
 *   XDHYCD7th.txt    《现代汉语词典》第7版社区转录（中文，版权数据，仅本地使用）
 *   cilin.utf8.txt   同义词词林扩展版（主题标签辅助）
 *   jieba-dict.txt   jieba 词典（只取词频/词性，不做词表）
 *
 * 输出：
 *   server/data/dict-v2.json          可直接导入 dictionary 表的记录
 *   server/data/dict-v2.report.json   构建报告（覆盖/抽样/分布）
 *
 * 用法：node scripts/dict-v2/build.js
 */

const fs = require('fs')
const path = require('path')

const CACHE = path.join(__dirname, '../../.dict-cache')
const OUT_DIR = path.join(__dirname, '../../data')
const OUT_FILE = path.join(OUT_DIR, 'dict-v2.json')
const REPORT_FILE = path.join(OUT_DIR, 'dict-v2.report.json')

const read = (name) => fs.readFileSync(path.join(CACHE, name), 'utf8').replace(/^\uFEFF/, '')
const isChineseWord = (word, min = 2, max = 6) =>
  typeof word === 'string' &&
  word.length >= min &&
  word.length <= max &&
  /^[\u4e00-\u9fff]+$/.test(word)

function parseTsv(name) {
  const lines = read(name).split(/\r?\n/).filter(Boolean)
  const header = lines.shift().split('\t')
  return lines.map((line) => {
    const cells = line.split('\t')
    const row = {}
    header.forEach((key, index) => {
      row[key] = cells[index] ?? ''
    })
    return row
  })
}

function parseCycb() {
  const rows = parseTsv('cycb2.tsv')
  const map = new Map()
  for (const row of rows) {
    const word = row['词语']
    if (!isChineseWord(word) || map.has(word)) continue
    map.set(word, {
      rank: Number(row['频序号']) || null,
      proper: row['专名分类'] || '',
      pinyin: row['拼音（声调型）'] || '',
    })
  }
  return map
}

function parseYiwu() {
  const rows = parseTsv('yiwu.tsv')
  const map = new Map()
  for (const row of rows) {
    const word = row['词语']
    if (!isChineseWord(word)) continue
    let entry = map.get(word)
    if (!entry) {
      entry = { pos: new Set(), grades: [], sems: new Set(), pinyin: '' }
      map.set(word, entry)
    }
    if (row['词性']) entry.pos.add(row['词性'])
    const grade = Number(row['分级'])
    if (Number.isInteger(grade) && grade >= 1 && grade <= 4) entry.grades.push(grade)
    if (row['义类编码']) entry.sems.add(row['义类编码'])
    if (!entry.pinyin && row['拼音']) entry.pinyin = row['拼音']
  }
  return map
}

function parseSem() {
  const rows = parseTsv('yiwu_sem.tsv')
  const map = new Map()
  for (const row of rows) {
    if (row['义类编码']) map.set(row['义类编码'], row['义类名称'] || '')
  }
  return map
}

function parseCilin() {
  const map = new Map()
  for (const line of read('cilin.utf8.txt').split(/\r?\n/)) {
    const matched = /^([A-Za-z0-9]+[=#@])\s*(.*)$/.exec(line.trim())
    if (!matched) continue
    const code = matched[1].slice(0, -1)
    for (const word of matched[2].split(/\s+/)) {
      if (isChineseWord(word) && !map.has(word)) map.set(word, code)
    }
  }
  return map
}

function parseIdiom() {
  const list = JSON.parse(read('idiom.json'))
  const map = new Map()
  for (const row of list) {
    const word = row.word
    if (!isChineseWord(word) || map.has(word)) continue
    map.set(word, {
      explanation: row.explanation || '',
      derivation: row.derivation || '',
      pinyin: row.pinyin || '',
    })
  }
  return map
}

function parseCi() {
  const list = JSON.parse(read('ci.json'))
  const map = new Map()
  for (const row of list) {
    const word = row.ci
    if (!isChineseWord(word) || map.has(word)) continue
    map.set(word, row.explanation || '')
  }
  return map
}

function parseXdh() {
  const map = new Map()
  for (const line of read('XDHYCD7th.txt').split(/\r?\n/)) {
    const matched = /^【([^】]+)】(.*)$/.exec(line)
    if (!matched) continue
    const word = matched[1]
    const rest = matched[2].trim()
    if (!isChineseWord(word)) continue
    const previous = map.get(word)
    // 同一词头可能出现多次，保留第一个有内容的释义
    if (!previous || (!previous.rest && rest)) map.set(word, { rest })
  }
  return map
}

function parseManual() {
  return JSON.parse(fs.readFileSync(path.join(__dirname, '../../data/dict-v2-manual.json'), 'utf8'))
}

function parseMapull() {
  const list = JSON.parse(read('mapull-word.json'))
  const map = new Map()
  for (const row of list) {
    const word = row.word
    if (!isChineseWord(word) || map.has(word)) continue
    map.set(word, row.explanation || '')
  }
  return map
}

function parseJieba() {
  const map = new Map()
  for (const line of read('jieba-dict.txt').split(/\r?\n/)) {
    const parts = line.trim().split(/\s+/)
    if (parts.length < 2) continue
    const word = parts[0]
    if (!isChineseWord(word) || map.has(word)) continue
    map.set(word, { freq: Number(parts[1]) || 0, pos: parts[2] || '' })
  }
  return map
}

// ---------------------------------------------------------------------------
// 文本清洗
// ---------------------------------------------------------------------------

const PINYIN_PREFIX = /^[\p{Script=Latin}\s·•’'\-]+(?=[〈（＜\u4e00-\u9fff❶❷❸❹❺❻❼❽❾❿])/u
const SENSE_MARKER = /[❶❷❸❹❺❻❼❽❾❿①②③④⑤⑥⑦⑧⑨⑩]/g
const GRAMMAR_LABEL = /^(助动词|时间词|趋向动词|属性词|拟声词|叹词|数量词|方位词|代词|副词|介词|连词|助词|名词|动词|形容词)[。；]?/

function trimToSentence(text, maxLength) {
  if (text.length <= maxLength) return text
  const window = text.slice(0, maxLength)
  const cut = Math.max(
    window.lastIndexOf('。'),
    window.lastIndexOf('；'),
    window.lastIndexOf('！'),
    window.lastIndexOf('？'),
  )
  return cut >= 12 ? text.slice(0, cut + 1) : text.slice(0, maxLength) + '。'
}

function normalizeMeaning(text) {
  let value = text.replace(/\s+/g, ' ').trim()
  value = value.replace(/^[，。；、]+/, '').replace(/[，、；]+$/, '')
  value = value.replace(/﹑/g, '、').replace(/;/g, '；')
  value = value.replace(/（）/g, '')
  if (!value || value.length < 2) return null
  value = value.replace(/。；/g, '；').replace(/；。/g, '。').replace(/；+/g, '；')
  if (!/[。！？]$/.test(value)) value += '。'
  return value
}

function stripExamples(text) {
  let value = text
  // 冒号后是例句时，只保留释义部分
  const colon = value.indexOf('：')
  if (colon > 0) {
    const after = value.slice(colon + 1)
    if (/[～｜]/.test(after)) value = value.slice(0, colon)
  }
  value = value.replace(/｜.*$/g, '')
  value = value.replace(/～[^。；，]*/g, '')
  return value
}

function splitSenses(text) {
  return text
    .split(SENSE_MARKER)
    .map((item) => item.trim())
    .filter(Boolean)
}

function cleanXdh(raw, word) {
  let value = raw.trim()
  if (!value) return null
  // 词条可能以 ¹ ² 等上标区分同形词
  value = value.replace(/^[\s¹²³⁴⁵⁶⁷⁸⁹⁰]+/, '')
  // 去掉词头后的异体/儿化标注，如（胞子）、（～儿）
  value = value.replace(/^（[^）]*）/, '')
  value = value.replace(/（[^）]*[～][^）]*）/g, '')
  value = value.replace(PINYIN_PREFIX, '')
  // 去掉纯拼音/外文括注，如（qúyù）
  value = value.replace(/（[\p{Script=Latin}\s·’'0-9\-]+）/gu, '')
  value = value.replace(/＜[^＞]*＞/g, '')
  value = value.replace(/〈[^〉]*〉/g, '')
  value = value.replace(/\[[^\]]*\]\s*$/g, '')
  value = value.replace(/(另见|参见|参看|见)\s*\d+\s*页[^。]*。?/g, '')
  value = value.replace(GRAMMAR_LABEL, '')
  value = value.replace(/(属性词|时间词|助动词|趋向动词|数量词|方位词)\./g, '')
  const senses = splitSenses(value).map(stripExamples).filter(Boolean)
  if (senses.length > 0) value = senses.slice(0, 2).join('；')
  value = value.replace(/^\d+[.、]\s*/, '')
  value = value.replace(/旧读[^）]*）?/g, '')
  // 去掉括号内混有拉丁字母的编码/外文标注
  value = value.replace(/（[^）]{0,24}[A-Za-z][^）]{0,24}）/g, '')
  // 清理未闭合的括号
  const openCount = (value.match(/（/g) || []).length
  const closeCount = (value.match(/）/g) || []).length
  if (openCount > closeCount) {
    const index = value.lastIndexOf('（')
    if (index >= 0) value = value.slice(0, index)
  } else if (closeCount > openCount) {
    value = value.replace(/）/, '')
  }
  value = value.replace(/^[）\s；，。]+/, '').replace(/^（(?=[；，。])/, '').replace(/[（\s]+$/, '')
  value = value.replace(/\([^)]{0,24}[A-Za-z][^)]{0,24}\)/g, '')
  value = value.replace(/[▲◆■●]/g, '')
  value = value.replace(/(?<=[\u4e00-\u9fff])u(?=[；。，、])/g, '')
  if (/^(见|参看|参见|同上)/.test(value) && /页/.test(value)) return null
  return normalizeMeaning(trimToSentence(value, 100))
}

function cleanCi(raw, word) {
  let value = raw.trim()
  if (!value) return null
  value = value.replace(SENSE_MARKER, ' ')
  const senses = value
    .split(/\s*\d+[.、]\s*/)
    .map((item) => stripExamples(item).trim())
    .filter(Boolean)
  if (senses.length > 0) value = senses.slice(0, 2).join('；')
  value = value.replace(/﹑/g, '、').replace(/～/g, word)
  return normalizeMeaning(trimToSentence(value, 100))
}

function cleanMapull(raw, word) {
  let value = raw.trim()
  if (!value) return null
  value = value.replace(/^（[^）]*）/, '')
  value = value.replace(/〈[^〉]*〉/g, '')
  const senses = splitSenses(value).map(stripExamples).filter(Boolean)
  if (senses.length > 0) value = senses.slice(0, 2).join('；')
  value = value.replace(/﹑/g, '、').replace(/～/g, word)
  return normalizeMeaning(trimToSentence(value, 100))
}

function cleanIdiom(raw, word) {
  let value = raw.trim()
  if (!value) return null
  value = value.replace(/～/g, word)
  value = value.replace(/｜.*$/g, '')
  return normalizeMeaning(trimToSentence(value, 100))
}

// ---------------------------------------------------------------------------
// 标签
// ---------------------------------------------------------------------------

const POS_LABEL = {
  名: '名词',
  动: '动词',
  形: '形容词',
  副: '副词',
  代: '其他',
  介: '其他',
  连: '其他',
  助: '其他',
  叹: '其他',
  拟声: '其他',
  数: '其他',
  量: '其他',
  数量: '其他',
}

const JIEBA_POS_LABEL = {
  n: '名词',
  nr: '名词',
  ns: '名词',
  nt: '名词',
  nz: '名词',
  vn: '名词',
  v: '动词',
  a: '形容词',
  an: '形容词',
  ad: '副词',
  d: '副词',
  b: '形容词',
  z: '形容词',
  j: '名词',
  s: '名词',
  t: '名词',
  f: '名词',
}

const GRADE_LABEL = {
  1: '小学低',
  2: '小学中',
  3: '小学高',
  4: '初中',
}

const FUNC_YIWU_POS = new Set(['代', '介', '连', '助', '叹', '拟声', '数', '量', '数量'])
const FUNC_JIEBA_POS = new Set(['r', 'p', 'c', 'u', 'y', 'e', 'o', 'q', 'm', 'mq'])

const TOPICS = new Set([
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

function topicFromSemPath(semName) {
  if (!semName) return null
  if (/^生物\/人(?:\/|$)/.test(semName)) return '人物'
  if (/^生物\/动物(?:\/|$)/.test(semName)) return '动物'
  if (/^生物\/植物(?:\/|$)/.test(semName)) return '植物'
  if (/^具体事物\/自然物(?:\/|$)/.test(semName)) return '自然'
  if (/^具体事物\/食物(?:\/|$)/.test(semName)) return '食物'
  if (/^具体事物\/(建筑物|生活用品|器具|材料|文化用品|药物)(?:\/|$)/.test(semName)) return '生活'
  if (/^时空\/时间(?:\/|$)/.test(semName)) return '时间'
  if (/^时空\/空间(?:\/|$)/.test(semName)) return '空间'
  if (/^生物活动\/(心理活动|表情)(?:\/|$)/.test(semName)) return '情感'
  if (/^生物活动\/(肢体动作|头部动作|全身动作)(?:\/|$)/.test(semName)) return '动作'
  if (/^生物活动\/(生活|生理活动|境遇)(?:\/|$)/.test(semName)) return '生活'
  if (/^社会活动\/(交往|管理|生产|经贸|予 取|信仰)(?:\/|$)/.test(semName)) return '社会'
  if (/^社会活动\/(争斗|斗争|司法)(?:\/|$)/.test(semName)) return '社会'
  if (/^社会活动\/(文 体 医|文体 医疗|交通)(?:\/|$)/.test(semName)) return '文化'
  if (/^运动与变化\/(位置改变|从属)(?:\/|$)/.test(semName)) return '动作'
  if (/^运动与变化\/自然现象变化(?:\/|$)/.test(semName)) return '自然'
  if (/^抽象事物\/(政治|社会|经济)(?:\/|$)/.test(semName)) return '社会'
  if (/^抽象事物\/事情(?:\/|$)/.test(semName)) return semName.includes('生活') ? '生活' : null
  if (/^抽象事物\/属性(?:\/|$)/.test(semName)) return semName.includes('性格') ? '情感' : null
  if (/^抽象事物\/军事(?:\/|$)/.test(semName)) return '军事'
  if (/^抽象事物\/(科教|文体 医疗|文体)(?:\/|$)/.test(semName)) return '文化'
  if (/^抽象事物\/意识(?:\/|$)/.test(semName)) return '情感'
  if (/^性质与状态\/(感觉|情状)(?:\/|$)/.test(semName)) return '情感'
  return null
}

const CILIN_TOPIC = {
  Aa: '人物', Ab: '人物', Ac: '人物', Ad: '人物', Ae: '人物', Af: '人物',
  Ag: '人物', Ah: '人物', Ai: '人物', Aj: '人物', Ak: '人物', Al: '人物',
  Am: '人物', An: '人物',
  Bb: '生活', Bc: '空间', Bd: '自然', Be: '自然', Bf: '自然', Bg: '自然',
  Bh: '植物', Bi: '动物', Bj: '自然', Bk: '身体', Bl: '身体', Bm: '生活',
  Bn: '生活', Bo: '科技', Bp: '生活', Bq: '生活', Br: '食物',
  Ca: '时间', Cb: '空间',
  Da: '社会', De: '情感', Df: '文化', Dh: '文化', Di: '社会', Dj: '社会',
  Dk: '文化', Dl: '身体', Dm: '社会', Dn: '科技',
  Ee: '情感', Ef: '社会',
  Fa: '动作', Fb: '动作', Fc: '动作', Fd: '动作',
  Ga: '情感', Gb: '情感', Gc: '情感',
  Ha: '社会', Hb: '军事', Hc: '社会', Hd: '生活', He: '社会', Hf: '生活',
  Hg: '文化', Hh: '文化', Hi: '社会', Hj: '生活', Hk: '文化', Hl: '文化',
  Hm: '社会', Hn: '社会',
  Ia: '时间', Ib: '生活', Ic: '情感', Id: '动作', Ie: '科技', If: '生活',
  Ig: '动作', Ih: '动作',
  Je: '社会',
  Kb: '空间',
}

function topicFromCilin(code) {
  if (!code) return null
  return CILIN_TOPIC[code.slice(0, 2)] || null
}

function buildTags(word, context) {
  const tags = []
  if (context.isIdiom) tags.push(word.length === 4 ? '成语' : '惯用语')
  else if (context.proper) tags.push('专名')
  else tags.push('常用词')

  if (!context.isIdiom) {
    const posLabels = []
    if (context.yiwu) {
      for (const pos of context.yiwu.pos) {
        const label = POS_LABEL[pos]
        if (label && label !== '其他' && !posLabels.includes(label)) posLabels.push(label)
      }
    }
    if (posLabels.length === 0 && context.jieba) {
      const label = JIEBA_POS_LABEL[context.jieba.pos]
      if (label && !posLabels.includes(label)) posLabels.push(label)
    }
    for (const label of posLabels.slice(0, 2)) tags.push(label)
  }

  if (context.yiwu && context.yiwu.grades.length > 0) {
    const grade = Math.min(...context.yiwu.grades)
    const label = GRADE_LABEL[grade]
    if (label) tags.push(label)
  }

  const topics = []
  if (context.yiwu) {
    for (const sem of context.yiwu.sems) {
      const topic = topicFromSemPath(context.semPath.get(sem))
      if (topic && !topics.includes(topic)) topics.push(topic)
    }
  }
  if (topics.length === 0 && context.cilin) {
    const topic = topicFromCilin(context.cilin)
    if (topic && !topics.includes(topic)) topics.push(topic)
  }
  if (context.isIdiom && word.length === 4 && !topics.includes('典故')) topics.push('典故')
  for (const topic of topics.slice(0, 2)) {
    if (TOPICS.has(topic) && !tags.includes(topic)) tags.push(topic)
  }

  return [...new Set(tags)].slice(0, 6)
}

// ---------------------------------------------------------------------------
// 主流程
// ---------------------------------------------------------------------------

function main() {
  console.log('读取数据源...')
  const cycb = parseCycb()
  const yiwu = parseYiwu()
  const semPath = parseSem()
  const cilin = parseCilin()
  const idiom = parseIdiom()
  const ci = parseCi()
  const xdh = parseXdh()
  const mapull = parseMapull()
  const manual = parseManual()
  const jieba = parseJieba()
  console.log(
    `常用词表 ${cycb.size}，义务教育词表 ${yiwu.size}，义类 ${semPath.size}，词林 ${cilin.size}，成语 ${idiom.size}，新华词典 ${ci.size}，现代汉语词典 ${xdh.size}，mapull ${mapull.size}，jieba ${jieba.size}`,
  )

  const candidates = new Map()
  const functionRemoved = []

  const addCandidate = (word, data) => {
    const y = yiwu.get(word)
    const j = jieba.get(word)
    if (y && y.pos.size > 0) {
      const hasContent = [...y.pos].some((pos) => pos && !FUNC_YIWU_POS.has(pos))
      if (!hasContent) {
        functionRemoved.push(word)
        return
      }
    } else if (j && FUNC_JIEBA_POS.has(j.pos)) {
      functionRemoved.push(word)
      return
    }
    candidates.set(word, {
      word,
      rank: data.rank ?? null,
      proper: data.proper || '',
      pinyin: data.pinyin || y?.pinyin || '',
      isIdiom: idiom.has(word),
      yiwu: y,
      jieba: j,
      cilin: cilin.get(word) || '',
    })
  }

  for (const [word, data] of cycb) addCandidate(word, data)

  let idiomAdded = 0
  for (const [word, data] of idiom) {
    if (candidates.has(word)) continue
    const freq = jieba.get(word)?.freq || 0
    if (freq < 5) continue
    addCandidate(word, { rank: null, proper: '', pinyin: data.pinyin })
    if (candidates.has(word)) idiomAdded += 1
  }

  console.log(`候选 ${candidates.size}（其中成语补充 ${idiomAdded}），剔除虚词 ${functionRemoved.length}`)

  // 先算非成语排名，用于稀有度
  const nonIdiom = [...candidates.values()].filter((item) => !item.isIdiom)
  nonIdiom.sort((a, b) => (a.rank ?? Number.MAX_SAFE_INTEGER) - (b.rank ?? Number.MAX_SAFE_INTEGER))
  const nonIdiomCount = nonIdiom.length
  const maxRank = Math.max(...nonIdiom.map((item) => item.rank || 1), 1)
  const rankIndex = new Map()
  nonIdiom.forEach((item, index) => rankIndex.set(item.word, index))

  const meaningSource = new Map()
  const records = []
  const missingMeanings = []
  const meaningSamples = []

  for (const item of candidates.values()) {
    let meaning = null
    let source = null
    if (manual[item.word]) {
      meaning = normalizeMeaning(manual[item.word])
      source = 'manual'
    }
    if (!meaning && item.isIdiom && idiom.has(item.word)) {
      const cleaned = cleanIdiom(idiom.get(item.word).explanation, item.word)
      if (cleaned) {
        meaning = cleaned
        source = 'idiom'
      }
    }
    if (!meaning && xdh.has(item.word)) {
      const cleaned = cleanXdh(xdh.get(item.word).rest, item.word)
      if (cleaned) {
        meaning = cleaned
        source = 'xdh'
      }
    }
    if (!meaning && mapull.has(item.word)) {
      const cleaned = cleanMapull(mapull.get(item.word), item.word)
      if (cleaned) {
        meaning = cleaned
        source = 'mapull'
      }
    }
    if (!meaning && ci.has(item.word)) {
      const cleaned = cleanCi(ci.get(item.word), item.word)
      if (cleaned) {
        meaning = cleaned
        source = 'ci'
      }
    }

    let rarity
    let frequency
    if (item.isIdiom) {
      rarity = 'idiom'
      frequency = item.rank
        ? Math.max(0, 1 - (item.rank - 1) / maxRank)
        : Math.min(1, (item.jieba?.freq || 1) / 1000)
    } else {
      const index = rankIndex.get(item.word) ?? nonIdiomCount
      const pct = nonIdiomCount > 0 ? index / nonIdiomCount : 1
      rarity = pct < 0.3 ? 'common' : pct < 0.6 ? 'normal' : 'rare'
      frequency = item.rank
        ? Math.max(0, 1 - (item.rank - 1) / maxRank)
        : Math.min(1, (item.jieba?.freq || 1) / 1000)
    }

    const tags = buildTags(item.word, {
      isIdiom: item.isIdiom,
      proper: item.proper,
      yiwu: item.yiwu,
      jieba: item.jieba,
      cilin: item.cilin,
      semPath,
    })

    if (meaning && !/[一-鿿]/.test(meaning)) meaning = null
    if (meaning) {
      meaningSource.set(source, (meaningSource.get(source) || 0) + 1)
      if (meaningSamples.length < 20) {
        meaningSamples.push({ word: item.word, source, meaning })
      }
    } else if (missingMeanings.length < 80) {
      missingMeanings.push(item.word)
    }

    records.push({
      word: item.word,
      length: item.word.length,
      frequency: Number(frequency.toFixed(4)),
      rarity,
      tags,
      chars: [...item.word],
      meaning,
    })
  }

  records.sort((a, b) => {
    if (a.rarity !== b.rarity) return a.rarity.localeCompare(b.rarity)
    if (a.length !== b.length) return a.length - b.length
    return a.word.localeCompare(b.word, 'zh-Hans-CN')
  })

  const countBy = (keyFn) => {
    const map = new Map()
    for (const record of records) {
      const key = keyFn(record)
      map.set(key, (map.get(key) || 0) + 1)
    }
    return Object.fromEntries([...map.entries()].sort((a, b) => b[1] - a[1]))
  }

  const tagCount = new Map()
  for (const record of records) {
    for (const tag of record.tags) tagCount.set(tag, (tagCount.get(tag) || 0) + 1)
  }

  const topicCoverage = records.filter((record) =>
    record.tags.some((tag) => TOPICS.has(tag) && tag !== '典故'),
  ).length
  const anyTopicCoverage = records.filter((record) =>
    record.tags.some((tag) => TOPICS.has(tag)),
  ).length
  const gradeCoverage = records.filter((record) =>
    record.tags.some((tag) => ['小学低', '小学中', '小学高', '初中'].includes(tag)),
  ).length
  const posCoverage = records.filter((record) =>
    record.tags.some((tag) => ['名词', '动词', '形容词', '副词'].includes(tag)),
  ).length

  const meaningCount = records.filter((record) => record.meaning).length
  const report = {
    generatedAt: new Date().toISOString(),
    sourceSizes: {
      cycb: cycb.size,
      yiwu: yiwu.size,
      sem: semPath.size,
      cilin: cilin.size,
      idiom: idiom.size,
      ci: ci.size,
      xdh: xdh.size,
      mapull: mapull.size,
      manual: Object.keys(manual).length,
      jieba: jieba.size,
    },
    total: records.length,
    length: countBy((record) => record.length),
    rarity: countBy((record) => record.rarity),
    type: countBy((record) =>
      record.tags.includes('成语')
        ? '成语'
        : record.tags.includes('惯用语')
          ? '惯用语'
          : record.tags.includes('专名')
            ? '专名'
            : '常用词',
    ),
    meaning: {
      covered: meaningCount,
      ratio: Number((meaningCount / records.length).toFixed(4)),
      bySource: Object.fromEntries([...meaningSource.entries()].sort((a, b) => b[1] - a[1])),
      samples: meaningSamples,
      missingSamples: missingMeanings,
    },
    tags: {
      top: Object.fromEntries([...tagCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30)),
      posCoverage,
      topicCoverage,
      anyTopicCoverage,
      gradeCoverage,
    },
    functionRemoved: {
      count: functionRemoved.length,
      samples: functionRemoved.slice(0, 40),
    },
    samples: records
      .filter((_, index) => index % Math.max(1, Math.floor(records.length / 30)) === 0)
      .slice(0, 30)
      .map((record) => ({ word: record.word, tags: record.tags, meaning: record.meaning })),
  }

  fs.mkdirSync(OUT_DIR, { recursive: true })
  fs.writeFileSync(OUT_FILE, JSON.stringify(records, null, 2))
  fs.writeFileSync(REPORT_FILE, JSON.stringify(report, null, 2))

  console.log(`写入 ${OUT_FILE}（${records.length} 条）`)
  console.log(`写入 ${REPORT_FILE}`)
  console.log(
    `释义覆盖 ${meaningCount}/${records.length}（${(meaningCount / records.length * 100).toFixed(1)}%），来源 ${JSON.stringify(report.meaning.bySource)}`,
  )
  console.log(
    `标签覆盖：词性 ${(posCoverage / records.length * 100).toFixed(1)}%，主题 ${(topicCoverage / records.length * 100).toFixed(1)}%（含典故 ${(anyTopicCoverage / records.length * 100).toFixed(1)}%），学段 ${(gradeCoverage / records.length * 100).toFixed(1)}%`,
  )
  console.log('长度分布', report.length)
  console.log('稀有度分布', report.rarity)
  console.log('缺失释义示例', missingMeanings.slice(0, 20).join(' '))
}

main()
