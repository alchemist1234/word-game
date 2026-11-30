import { describe, expect, it } from 'vitest'
import { describeStartError } from './startError'

function errorLike(shape: {
  message?: string
  code?: string
  status?: number
}): Error {
  const error = new Error(shape.message ?? 'boom') as Error & {
    code?: string
    status?: number
  }
  if (shape.code) error.code = shape.code
  if (shape.status !== undefined) error.status = shape.status
  return error
}

describe('describeStartError：开局失败文案', () => {
  it('体力不足：不展示内部码，给出恢复说明并禁止重试', () => {
    const info = describeStartError(
      errorLike({ code: 'STAMINA_EXHAUSTED', status: 403 }),
    )
    expect(info.message).toContain('体力不足')
    expect(info.message).toContain('每小时恢复')
    expect(info.retryable).toBe(false)
  })

  it('关卡未解锁：保留业务文案并禁止重试', () => {
    const info = describeStartError(
      errorLike({ message: '关卡尚未解锁', status: 403 }),
    )
    expect(info.message).toContain('尚未解锁')
    expect(info.retryable).toBe(false)
  })

  it('无可用网格：可重试', () => {
    const info = describeStartError(
      errorLike({ message: '暂无可用网格，请稍后重试', status: 404 }),
    )
    expect(info.message).toContain('暂无可用网格')
    expect(info.retryable).toBe(true)
  })

  it('网络错误：给出网络提示并可重试', () => {
    const info = describeStartError(new TypeError('Failed to fetch'))
    expect(info.message).toContain('网络异常')
    expect(info.retryable).toBe(true)
  })

  it('5xx 技术文案不透传', () => {
    const info = describeStartError(
      errorLike({ message: 'Internal server error', status: 500 }),
      '关卡加载失败，请重试',
    )
    expect(info.message).toBe('关卡加载失败，请重试')
    expect(info.retryable).toBe(true)
  })

  it('未知错误使用调用方 fallback', () => {
    expect(describeStartError(null, '自定义失败')).toEqual({
      message: '自定义失败',
      retryable: true,
    })
    expect(describeStartError(new Error('unexpected'), '自定义失败')).toEqual({
      message: '自定义失败',
      retryable: true,
    })
  })

  it('socket 层错误按网络异常处理', () => {
    expect(describeStartError(new Error('socket hang up'))).toEqual({
      message: '网络异常，请检查网络后重试',
      retryable: true,
    })
  })

  it('401 / 429 分别返回登录失效和限流提示', () => {
    expect(
      describeStartError(errorLike({ status: 401 })).retryable,
    ).toBe(false)
    expect(describeStartError(errorLike({ status: 429 })).retryable).toBe(true)
  })
})
