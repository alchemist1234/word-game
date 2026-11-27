import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'crypto'
import { config } from '../../common/config'

/**
 * TOTP secret 加密与恢复码哈希。
 * 使用 AES-256-GCM，密钥由 ADMIN_MFA_SECRET（缺省复用 ADMIN_JWT_SECRET）派生。
 */
const VERSION = 'v1'
const ALGORITHM = 'aes-256-gcm'
const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const RECOVERY_CODE_BYTES = 8
const DEFAULT_RECOVERY_CODE_COUNT = 10

function deriveKey(): Buffer {
  return createHash('sha256')
    .update(`admin-mfa:${config.admin.mfa.secret}`)
    .digest()
}

/** 恢复码哈希使用独立派生的服务端密钥（HMAC），避免库泄露后离线枚举 */
function recoveryKey(): Buffer {
  return createHash('sha256')
    .update(`admin-mfa-recovery-key:${config.admin.mfa.secret}`)
    .digest()
}

export function encryptMfaSecret(plain: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv(ALGORITHM, deriveKey(), iv)
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return [
    VERSION,
    iv.toString('base64'),
    tag.toString('base64'),
    encrypted.toString('base64'),
  ].join(':')
}

export function decryptMfaSecret(payload: string): string {
  const parts = payload.split(':')
  if (parts.length !== 4 || parts[0] !== VERSION) {
    throw new Error('unsupported MFA secret format')
  }
  const iv = Buffer.from(parts[1], 'base64')
  const tag = Buffer.from(parts[2], 'base64')
  const encrypted = Buffer.from(parts[3], 'base64')
  const decipher = createDecipheriv(ALGORITHM, deriveKey(), iv)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString(
    'utf8',
  )
}

/** 生成 XXXX-XXXX 形式的恢复码（排除易混字符 I/O/0/1） */
export function generateRecoveryCodes(
  count = DEFAULT_RECOVERY_CODE_COUNT,
): string[] {
  const codes = new Set<string>()
  while (codes.size < count) {
    const bytes = randomBytes(RECOVERY_CODE_BYTES)
    let raw = ''
    for (const byte of bytes) {
      raw += RECOVERY_ALPHABET[byte % RECOVERY_ALPHABET.length]
    }
    codes.add(`${raw.slice(0, 4)}-${raw.slice(4)}`)
  }
  return [...codes]
}

export function normalizeRecoveryCode(input: string): string {
  return input.replace(/[\s-]/g, '').toUpperCase()
}

export function hashRecoveryCode(code: string): string {
  return createHmac('sha256', recoveryKey())
    .update(normalizeRecoveryCode(code))
    .digest('hex')
}

/** 返回命中的恢复码下标；未命中返回 -1 */
export function findRecoveryCode(
  code: string,
  hashes: readonly string[],
): number {
  const target = Buffer.from(hashRecoveryCode(code))
  for (let index = 0; index < hashes.length; index += 1) {
    const candidate = Buffer.from(hashes[index])
    if (
      candidate.length === target.length &&
      timingSafeEqual(candidate, target)
    ) {
      return index
    }
  }
  return -1
}
