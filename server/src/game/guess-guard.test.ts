import { describe, expect, it } from '@jest/globals'
import { FREE_INVALID_GUESSES, invalidCooldownMs } from './guess-guard'

describe('invalidCooldownMs', () => {
  it('leaves the first two invalid guesses free', () => {
    expect(invalidCooldownMs(0)).toBe(0)
    expect(invalidCooldownMs(1)).toBe(0)
    expect(invalidCooldownMs(FREE_INVALID_GUESSES)).toBe(0)
  })

  it('starts at 1.5s and grows by 1.5s, capped at 6s', () => {
    expect(invalidCooldownMs(3)).toBe(1500)
    expect(invalidCooldownMs(4)).toBe(3000)
    expect(invalidCooldownMs(5)).toBe(4500)
    expect(invalidCooldownMs(6)).toBe(6000)
    expect(invalidCooldownMs(20)).toBe(6000)
  })
})
