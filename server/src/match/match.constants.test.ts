import { describe, expect, it, jest } from '@jest/globals'
import { aiFillDelayMs, resolveAiFillAt } from './match.constants'

describe('aiFillDelayMs', () => {
  afterEach(() => jest.restoreAllMocks())

  it('休闲 1v1 在 6-9 秒内补位', () => {
    jest.spyOn(Math, 'random').mockReturnValue(0)
    expect(aiFillDelayMs('casual', 2)).toBe(6000)
    jest.spyOn(Math, 'random').mockReturnValue(0.999)
    const delay = aiFillDelayMs('casual', 2)
    expect(delay).toBeGreaterThanOrEqual(6000)
    expect(delay).toBeLessThanOrEqual(9000)
  })

  it('4 人混战比 1v1 更快开始补位', () => {
    jest.spyOn(Math, 'random').mockReturnValue(0)
    expect(aiFillDelayMs('casual', 4)).toBe(6000)
    jest.spyOn(Math, 'random').mockReturnValue(0.999)
    const delay = aiFillDelayMs('casual', 4)
    expect(delay).toBeGreaterThanOrEqual(6000)
    expect(delay).toBeLessThanOrEqual(8000)
  })

  it('段位赛给真人多留时间', () => {
    jest.spyOn(Math, 'random').mockReturnValue(0)
    expect(aiFillDelayMs('ranked', 2)).toBe(12000)
    jest.spyOn(Math, 'random').mockReturnValue(0.999)
    const delay = aiFillDelayMs('ranked', 4)
    expect(delay).toBeGreaterThanOrEqual(10000)
    expect(delay).toBeLessThanOrEqual(14000)
  })

  it('旧 meta 缺少 aiFillAt 时使用确定性回退，不立即补 AI', () => {
    expect(resolveAiFillAt({ enqueuedAt: '1000' }, 'casual', 2)).toBe(10000)
    expect(resolveAiFillAt({}, 'casual', 2)).toBe(Number.MAX_SAFE_INTEGER)
  })
})
