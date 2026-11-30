/**
 * 词库导入入口（兼容旧命令）
 *
 * 旧版这里直接解析 @node-rs/jieba 的 dict.txt 全量导入 33 万词条，
 * 会把人名/地名/数字/技术词组/切分残片一起带进词库，已停用。
 *
 * 新版词库：
 *   1. node scripts/dict-v2/build.js   生成 data/dict-v2.json（离线）
 *   2. node scripts/dict-v2/import.js  备份 + 清空 + 导入 + 广播
 *
 * 本文件只做转发，保留 `npx ts-node src/scripts/import-dict.ts` 的旧入口。
 */
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'

const script = resolve(__dirname, '../../scripts/dict-v2/import.js')
execFileSync(process.execPath, [script, ...process.argv.slice(2)], {
  stdio: 'inherit',
})
