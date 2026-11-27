import { Injectable } from '@nestjs/common'
import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'crypto'

const PREFIX = 'scrypt'
const SALT_LENGTH = 16
const KEY_LENGTH = 64
const SCRYPT_N = 16384
const SCRYPT_R = 8
const SCRYPT_P = 1
const MAX_MEM = 64 * 1024 * 1024

export const ADMIN_PASSWORD_MIN_LENGTH = 10
export const ADMIN_PASSWORD_MAX_LENGTH = 64
/** 10-64 位且同时包含字母与数字（技术设计 §5.1） */
export const ADMIN_PASSWORD_RULE = /^(?=.*[A-Za-z])(?=.*\d)[\s\S]{10,64}$/
export const ADMIN_PASSWORD_MESSAGE = '密码需 10-64 位且同时包含字母和数字'

function deriveKey(
  password: string,
  salt: Buffer,
  keyLength: number,
  options: ScryptOptions,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keyLength, options, (error, derivedKey) => {
      if (error) reject(error)
      else resolve(derivedKey)
    })
  })
}

/** 密码哈希：Node 内置 scrypt，格式 scrypt$N$r$p$salt$hash（技术设计 §5.1） */
@Injectable()
export class AdminPasswordService {
  async hash(password: string): Promise<string> {
    const salt = randomBytes(SALT_LENGTH)
    const key = await deriveKey(password, salt, KEY_LENGTH, {
      N: SCRYPT_N,
      r: SCRYPT_R,
      p: SCRYPT_P,
      maxmem: MAX_MEM,
    })
    return [
      PREFIX,
      SCRYPT_N.toString(),
      SCRYPT_R.toString(),
      SCRYPT_P.toString(),
      salt.toString('base64'),
      key.toString('base64'),
    ].join('$')
  }

  async verify(password: string, stored: string): Promise<boolean> {
    if (typeof password !== 'string' || typeof stored !== 'string') return false
    const parts = stored.split('$')
    if (parts.length !== 6 || parts[0] !== PREFIX) return false
    const n = Number(parts[1])
    const r = Number(parts[2])
    const p = Number(parts[3])
    if (
      !Number.isInteger(n) ||
      !Number.isInteger(r) ||
      !Number.isInteger(p) ||
      n < 1024 ||
      n > 1 << 20 ||
      r < 1 ||
      r > 32 ||
      p < 1 ||
      p > 16
    ) {
      return false
    }
    const salt = Buffer.from(parts[4], 'base64')
    const expected = Buffer.from(parts[5], 'base64')
    if (salt.length === 0 || expected.length === 0) return false
    try {
      const actual = await deriveKey(password, salt, expected.length, {
        N: n,
        r,
        p,
        maxmem: MAX_MEM,
      })
      return actual.length === expected.length && timingSafeEqual(actual, expected)
    } catch {
      return false
    }
  }
}
