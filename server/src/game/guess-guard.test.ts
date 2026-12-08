import { describe, expect, it } from '@jest/globals'
import {
  INVALID_GUESS_LIMIT,
  INVALID_GUESS_PAUSE_MS,
  invalidPauseMs,
  invalidWindowKeys,
} from './guess-guard'

describe('invalidPauseMs', () => {
  it('does not pause below the burst threshold', () => {
    expect(invalidPauseMs(1)).toBe(0)
    expect(invalidPauseMs(INVALID_GUESS_LIMIT - 1)).toBe(0)
  })

  it('pauses once and does not accumulate with more guesses', () => {
    expect(invalidPauseMs(INVALID_GUESS_LIMIT)).toBe(INVALID_GUESS_PAUSE_MS)
    expect(invalidPauseMs(20)).toBe(INVALID_GUESS_PAUSE_MS)
  })
})

describe('invalidWindowKeys', () => {
  it('derives both keys from the session key', () => {
    expect(invalidWindowKeys('match_session:abc')).toEqual({
      window: 'match_session:abc:invalid-window',
      sequence: 'match_session:abc:invalid-window:seq',
    })
  })
})
