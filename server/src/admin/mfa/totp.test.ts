import {
  base32Decode,
  base32Encode,
  buildOtpauthUri,
  generateTotpSecret,
  totpCode,
  verifyTotp,
  verifyTotpStep,
} from './totp'

/** RFC 6238 测试密钥（ASCII "12345678901234567890"） */
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890', 'ascii'))

describe('TOTP (RFC 6238)', () => {
  it('encodes and decodes base32', () => {
    const bytes = Buffer.from('12345678901234567890', 'ascii')
    expect(base32Decode(base32Encode(bytes)).equals(bytes)).toBe(true)
  })

  it('matches the RFC 6238 SHA1 test vectors (8 digits)', () => {
    const vectors: Array<[seconds: number, code: string]> = [
      [59, '94287082'],
      [1111111109, '07081804'],
      [1111111111, '14050471'],
      [1234567890, '89005924'],
      [2000000000, '69279037'],
      [20000000000, '65353130'],
    ]
    for (const [seconds, code] of vectors) {
      expect(totpCode(RFC_SECRET, seconds * 1000, 8)).toBe(code)
    }
  })

  it('verifies the current code with a ±1 step window', () => {
    const timestamp = 1111111109 * 1000
    expect(verifyTotp(RFC_SECRET, '07081804', { digits: 8, timestampMs: timestamp })).toBe(
      true,
    )
    // 前一个时间窗
    expect(
      verifyTotp(RFC_SECRET, '07081804', { digits: 8, timestampMs: timestamp - 30_000 }),
    ).toBe(true)
    // 超出窗口
    expect(
      verifyTotp(RFC_SECRET, '07081804', { digits: 8, timestampMs: timestamp - 90_000 }),
    ).toBe(false)
  })

  it('returns the matched step for replay protection', () => {
    const timestamp = 1111111109 * 1000
    expect(
      verifyTotpStep(RFC_SECRET, '07081804', { digits: 8, timestampMs: timestamp }),
    ).toBe(Math.floor(timestamp / 1000 / 30))
    expect(
      verifyTotpStep(RFC_SECRET, '00000000', { digits: 8, timestampMs: timestamp }),
    ).toBeNull()
  })

  it('rejects malformed codes and secrets', () => {
    expect(verifyTotp(RFC_SECRET, '12345')).toBe(false)
    expect(verifyTotp(RFC_SECRET, 'abcdef')).toBe(false)
    expect(verifyTotp('INVALID!', '123456')).toBe(false)
  })

  it('generates a 32-character base32 secret', () => {
    const secret = generateTotpSecret()
    expect(secret).toMatch(/^[A-Z2-7]{32}$/)
    expect(secret).not.toBe(generateTotpSecret())
  })

  it('builds a scannable otpauth URI', () => {
    const uri = buildOtpauthUri({
      secret: 'ABC234',
      accountName: 'admin',
      issuer: '字海寻词运营管理端',
    })
    expect(uri.startsWith('otpauth://totp/')).toBe(true)
    expect(uri).toContain('secret=ABC234')
    expect(uri).toContain('algorithm=SHA1')
    expect(uri).toContain('digits=6')
    expect(uri).toContain('period=30')
  })
})
