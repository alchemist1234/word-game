import { AdminPasswordService, ADMIN_PASSWORD_RULE } from './admin-password.service'

describe('AdminPasswordService', () => {
  const service = new AdminPasswordService()

  it('hashes with scrypt format and verifies the same password', async () => {
    const hash = await service.hash('abc123456789')
    expect(hash.startsWith('scrypt$16384$8$1$')).toBe(true)
    await expect(service.verify('abc123456789', hash)).resolves.toBe(true)
  })

  it('rejects a wrong password', async () => {
    const hash = await service.hash('abc123456789')
    await expect(service.verify('abc123456780', hash)).resolves.toBe(false)
  })

  it('produces a different salt for every hash', async () => {
    const first = await service.hash('abc123456789')
    const second = await service.hash('abc123456789')
    expect(first).not.toBe(second)
  })

  it('rejects corrupted or unsupported stored hashes without throwing', async () => {
    await expect(service.verify('abc123456789', '')).resolves.toBe(false)
    await expect(service.verify('abc123456789', 'bcrypt$1$2$3$a$b')).resolves.toBe(false)
    await expect(service.verify('abc123456789', 'scrypt$9$8$1$c2FsdA==$aGFzaA==')).resolves.toBe(false)
  })

  it('enforces the 10-64 letters+digits policy', () => {
    expect(ADMIN_PASSWORD_RULE.test('abc123456789')).toBe(true)
    expect(ADMIN_PASSWORD_RULE.test('abc123')).toBe(false)
    expect(ADMIN_PASSWORD_RULE.test('abcdefghijkl')).toBe(false)
    expect(ADMIN_PASSWORD_RULE.test('123456789012')).toBe(false)
    expect(ADMIN_PASSWORD_RULE.test(`a1${'x'.repeat(63)}`)).toBe(false)
  })
})
