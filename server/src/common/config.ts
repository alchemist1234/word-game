import { readFileSync } from 'fs'
import { resolve } from 'path'

// 简单 .env 加载（无依赖，避免引入 dotenv）
try {
  const content = readFileSync(resolve(process.cwd(), '.env'), 'utf-8')
  for (const line of content.split('\n')) {
    const t = line.trim()
    if (!t || t.startsWith('#')) continue
    const i = t.indexOf('=')
    if (i < 0) continue
    const k = t.slice(0, i).trim()
    const v = t.slice(i + 1).trim()
    if (!process.env[k]) process.env[k] = v
  }
} catch {
  // .env 不存在时忽略，使用环境变量
}

const nodeEnv = process.env.NODE_ENV || 'development'
const isProduction = nodeEnv === 'production'
const dbSynchronize =
  process.env.DB_SYNCHRONIZE === 'true' ||
  (!isProduction && process.env.DB_SYNCHRONIZE !== 'false')

function positiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? '', 10)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback
}

/** 支持 2h / 30m / 7200 形式的时长配置 */
function durationSeconds(value: string | undefined, fallback: number): number {
  if (!value) return fallback
  const matched = /^(\d+)\s*([smhd])?$/i.exec(value.trim())
  if (!matched) return fallback
  const amount = Number.parseInt(matched[1], 10)
  const unit = (matched[2] ?? 's').toLowerCase()
  const multiplier = unit === 's' ? 1 : unit === 'm' ? 60 : unit === 'h' ? 3600 : 86400
  const seconds = amount * multiplier
  return Number.isInteger(seconds) && seconds > 0 ? seconds : fallback
}

const adminJwtSecret =
  process.env.ADMIN_JWT_SECRET || (isProduction ? '' : 'wordgame-admin-dev-secret-p0')

export const config = {
  app: {
    nodeEnv,
    isProduction,
    port: positiveInt(process.env.PORT, 3000),
    corsOrigin: process.env.CORS_ORIGIN || '*',
    // 默认信任一层反向代理；容器直连场景可设 TRUST_PROXY=false。
    trustProxy:
      process.env.TRUST_PROXY === 'false'
        ? false
        : positiveInt(process.env.TRUST_PROXY, 1),
  },
  jwtSecret: process.env.JWT_SECRET || (isProduction ? '' : 'wordgame-dev-secret-iterate4'),
  admin: {
    // 管理端独立密钥：与玩家 JWT 完全隔离（运营管理端技术设计 §5.2）
    jwtSecret: adminJwtSecret,
    tokenTtlSeconds: durationSeconds(process.env.ADMIN_TOKEN_TTL, 2 * 3600),
    mfa: {
      // 用于加密 TOTP secret；未单独配置时复用管理端 JWT 密钥
      secret: process.env.ADMIN_MFA_SECRET || adminJwtSecret || 'wordgame-mfa-dev',
      issuer: process.env.ADMIN_MFA_ISSUER || '字海寻词运营管理端',
      // 生产默认强制；开发可用 ADMIN_MFA_ENFORCED=false 关闭
      enforced:
        process.env.ADMIN_MFA_ENFORCED === 'true' ||
        (isProduction && process.env.ADMIN_MFA_ENFORCED !== 'false'),
      ticketTtlSeconds: positiveInt(process.env.ADMIN_MFA_TICKET_TTL, 5 * 60),
    },
    allowedOrigins: process.env.ADMIN_ALLOWED_ORIGINS || '',
    // 仅首次初始化使用；创建成功后可移除
    bootstrapUsername: process.env.ADMIN_BOOTSTRAP_USERNAME || '',
    bootstrapPassword: process.env.ADMIN_BOOTSTRAP_PASSWORD || '',
    login: {
      windowSec: positiveInt(process.env.ADMIN_LOGIN_WINDOW_SEC, 60),
      maxPerWindow: positiveInt(process.env.ADMIN_LOGIN_MAX_PER_WINDOW, 5),
      maxFailures: positiveInt(process.env.ADMIN_LOGIN_MAX_FAILURES, 5),
      lockSec: positiveInt(process.env.ADMIN_LOGIN_LOCK_SEC, 15 * 60),
    },
  },
  db: {
    type: 'postgres' as const,
    host: process.env.DB_HOST || 'localhost',
    port: positiveInt(process.env.DB_PORT, 5432),
    username: process.env.DB_USER || 'wordgame',
    password: process.env.DB_PASS || 'wordgame',
    database: process.env.DB_NAME || 'wordgame',
    synchronize: dbSynchronize,
    migrationsRun: process.env.DB_MIGRATIONS_RUN === 'true',
  },
  redis: {
    host: process.env.REDIS_HOST || 'localhost',
    port: positiveInt(process.env.REDIS_PORT, 6379),
    password: process.env.REDIS_PASSWORD || undefined,
    keyPrefix: process.env.REDIS_KEY_PREFIX || '',
  },
  economy: {
    // 超过阈值的管理端调整需要第二位管理员复核
    adminApproval: {
      coins: positiveInt(process.env.ADMIN_ECON_APPROVAL_COINS, 100000),
      diamonds: positiveInt(process.env.ADMIN_ECON_APPROVAL_DIAMONDS, 10000),
      stamina: positiveInt(process.env.ADMIN_ECON_APPROVAL_STAMINA, 5),
    },
  },
  wordApply: {
    threshold: positiveInt(process.env.WORD_APPLY_AUTO_MERGE_THRESHOLD, 10),
    dailyLimit: positiveInt(process.env.WORD_APPLY_DAILY_LIMIT, 5),
    // P1 安全收口：审核端未上线前默认只进入 pending，不自动污染正式词库。
    autoMergeEnabled: process.env.WORD_APPLY_AUTO_MERGE_ENABLED === 'true',
  },
}