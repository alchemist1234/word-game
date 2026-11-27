import { createHmac, randomBytes, timingSafeEqual } from 'crypto'

/**
 * 最小 TOTP（RFC 6238 / HMAC-SHA1）实现，避免为 MFA 引入新依赖。
 * 6 位、30 秒步长，兼容 Google Authenticator / 1Password 等。
 */
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const DEFAULT_DIGITS = 6
const DEFAULT_PERIOD_SEC = 30

export function base32Encode(buffer: Buffer): string {
  let bits = 0
  let value = 0
  let output = ''
  for (const byte of buffer) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31]
  }
  return output
}

export function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/=+$/g, '').replace(/[\s-]/g, '')
  let bits = 0
  let value = 0
  const bytes: number[] = []
  for (const char of clean) {
    const index = BASE32_ALPHABET.indexOf(char)
    if (index < 0) throw new Error('invalid base32 secret')
    value = (value << 5) | index
    bits += 5
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  return Buffer.from(bytes)
}

/** 20 字节随机密钥（160 bit） */
export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20))
}

export function hotp(secret: Buffer, counter: number, digits = DEFAULT_DIGITS): string {
  const buffer = Buffer.alloc(8)
  const high = Math.floor(counter / 0x100000000)
  buffer.writeUInt32BE(high, 0)
  buffer.writeUInt32BE(counter >>> 0, 4)
  const digest = createHmac('sha1', secret).update(buffer).digest()
  const offset = digest[digest.length - 1] & 0x0f
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff)
  return String(binary % 10 ** digits).padStart(digits, '0')
}

export function totpCode(
  secretBase32: string,
  timestampMs = Date.now(),
  digits = DEFAULT_DIGITS,
  periodSec = DEFAULT_PERIOD_SEC,
): string {
  const counter = Math.floor(timestampMs / 1000 / periodSec)
  return hotp(base32Decode(secretBase32), counter, digits)
}

export interface VerifyTotpOptions {
  window?: number
  digits?: number
  timestampMs?: number
  periodSec?: number
}

/** 校验 TOTP，返回命中的时间步（用于防重放）；失败返回 null */
export function verifyTotpStep(
  secretBase32: string,
  token: string,
  options: VerifyTotpOptions = {},
): number | null {
  const digits = options.digits ?? DEFAULT_DIGITS
  const window = options.window ?? 1
  const periodSec = options.periodSec ?? DEFAULT_PERIOD_SEC
  const normalized = typeof token === 'string' ? token.replace(/\s/g, '') : ''
  if (!new RegExp(`^\\d{${digits}}$`).test(normalized)) return null

  let secret: Buffer
  try {
    secret = base32Decode(secretBase32)
  } catch {
    return null
  }
  const counter = Math.floor((options.timestampMs ?? Date.now()) / 1000 / periodSec)
  for (let offset = -window; offset <= window; offset += 1) {
    const candidate = hotp(secret, counter + offset, digits)
    if (
      candidate.length === normalized.length &&
      timingSafeEqual(Buffer.from(candidate), Buffer.from(normalized))
    ) {
      return counter + offset
    }
  }
  return null
}

/** 校验 TOTP，允许前后 window 个时间窗（默认 ±1） */
export function verifyTotp(
  secretBase32: string,
  token: string,
  options: VerifyTotpOptions = {},
): boolean {
  return verifyTotpStep(secretBase32, token, options) !== null
}

export function buildOtpauthUri(params: {
  secret: string
  accountName: string
  issuer: string
  digits?: number
  periodSec?: number
}): string {
  const label = `${params.issuer}:${params.accountName}`
  const query = new URLSearchParams({
    secret: params.secret,
    issuer: params.issuer,
    algorithm: 'SHA1',
    digits: String(params.digits ?? DEFAULT_DIGITS),
    period: String(params.periodSec ?? DEFAULT_PERIOD_SEC),
  })
  return `otpauth://totp/${encodeURIComponent(label)}?${query.toString()}`
}
