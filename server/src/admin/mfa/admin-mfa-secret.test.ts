import {
  decryptMfaSecret,
  encryptMfaSecret,
  findRecoveryCode,
  generateRecoveryCodes,
  hashRecoveryCode,
  normalizeRecoveryCode,
} from './admin-mfa-secret'

describe('admin MFA secret storage', () => {
  it('encrypts with a random IV and round-trips', () => {
    const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
    const first = encryptMfaSecret(secret)
    const second = encryptMfaSecret(secret)
    expect(first.startsWith('v1:')).toBe(true)
    expect(first).not.toBe(second)
    expect(decryptMfaSecret(first)).toBe(secret)
  })

  it('rejects tampered ciphertexts', () => {
    const encrypted = encryptMfaSecret('SECRET')
    const parts = encrypted.split(':')
    const payload = Buffer.from(parts[3], 'base64')
    payload[0] ^= 0xff
    const tampered = [parts[0], parts[1], parts[2], payload.toString('base64')].join(':')
    expect(() => decryptMfaSecret(tampered)).toThrow()
    expect(() => decryptMfaSecret('plain-text')).toThrow()
  })
})

describe('recovery codes', () => {
  it('generates unique XXXX-XXXX codes without ambiguous characters', () => {
    const codes = generateRecoveryCodes(10)
    expect(codes).toHaveLength(10)
    expect(new Set(codes).size).toBe(10)
    for (const code of codes) {
      expect(code).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/)
    }
  })

  it('hashes case/format-insensitively', () => {
    expect(hashRecoveryCode('ABCD-EFGH')).toBe(hashRecoveryCode('abcd efgh'))
    expect(normalizeRecoveryCode(' abcd-efgh ')).toBe('ABCDEFGH')
  })

  it('finds and consumes the matching code index', () => {
    const codes = ['ABCD-EFGH', 'IJKL-MNPQ']
    const hashes = codes.map(hashRecoveryCode)
    expect(findRecoveryCode('abcd efgh', hashes)).toBe(0)
    expect(findRecoveryCode('IJKL-MNPQ', hashes)).toBe(1)
    expect(findRecoveryCode('ZZZZ-ZZZZ', hashes)).toBe(-1)
  })
})
