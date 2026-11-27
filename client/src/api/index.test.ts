import { describe, expect, it } from 'vitest'
import { readJson } from './index'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('readJson', () => {
  it('parses successful responses', async () => {
    await expect(
      readJson<{ ok: boolean }>(jsonResponse({ ok: true }), 'failed'),
    ).resolves.toEqual({ ok: true })
  })

  it('uses user-facing server messages for JSON errors', async () => {
    await expect(
      readJson(jsonResponse({ message: '次数已用完' }, 400), 'fallback'),
    ).rejects.toMatchObject({
      message: '次数已用完',
      status: 400,
    })
  })

  it('hides internal error codes but keeps the code', async () => {
    await expect(
      readJson(jsonResponse({ message: 'STAMINA_EXHAUSTED' }, 403), '使用道具失败'),
    ).rejects.toMatchObject({
      message: '使用道具失败',
      status: 403,
      code: 'STAMINA_EXHAUSTED',
    })
  })

  it('keeps structured error codes', async () => {
    await expect(
      readJson(
        jsonResponse(
          { code: 'RATE_LIMITED', message: '请求过于频繁，请稍后再试' },
          429,
        ),
        '请求失败',
      ),
    ).rejects.toMatchObject({
      message: '请求过于频繁，请稍后再试',
      status: 429,
      code: 'RATE_LIMITED',
    })
  })

  it('hides English technical messages', async () => {
    await expect(
      readJson(jsonResponse({ message: 'Internal server error' }, 500), '结算失败'),
    ).rejects.toMatchObject({
      message: '结算失败',
      status: 500,
    })
  })

  it('falls back when the error body is not JSON', async () => {
    await expect(
      readJson(new Response('oops', { status: 500 }), 'fallback'),
    ).rejects.toMatchObject({
      message: 'fallback',
      status: 500,
    })
  })
})
