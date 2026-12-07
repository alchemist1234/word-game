import { describe, it, expect } from '@jest/globals'
import {
  isValidThresholds,
  resolveStarThresholds,
  scaleStarsForMercy,
  starsFor,
} from './star-thresholds'

describe('star thresholds', () => {
  it('合法阈值必须严格递增', () => {
    expect(isValidThresholds([10, 20, 30])).toBe(true)
    expect(isValidThresholds([10, 10, 30])).toBe(false)
    expect(isValidThresholds([10, 30, 20])).toBe(false)
    expect(isValidThresholds([0, 20, 30])).toBe(false)
    expect(isValidThresholds([10, 20])).toBe(false)
  })

  it('容量足够时原样使用配置阈值', () => {
    expect(resolveStarThresholds([10, 20, 30], 30)).toEqual({
      thresholds: [10, 20, 30],
      adjusted: false,
    })
    expect(resolveStarThresholds([1, 2, 3], 4)).toEqual({
      thresholds: [1, 2, 3],
      adjusted: false,
    })
  })

  it('容量不足时只下调 3★，保留 1★/2★', () => {
    expect(resolveStarThresholds([10, 20, 30], 25)).toEqual({
      thresholds: [10, 20, 25],
      adjusted: true,
    })
    expect(resolveStarThresholds([1, 3, 4], 3)).toBeNull()
  })

  it('容量连 2★ 都撑不住时返回 null', () => {
    expect(resolveStarThresholds([10, 20, 30], 20)).toBeNull()
    expect(resolveStarThresholds([10, 20, 30], 0)).toBeNull()
    expect(resolveStarThresholds([10, 20, 30], Number.NaN)).toBeNull()
  })

  it('按阈值判定星级', () => {
    const thresholds = [10, 20, 30]
    expect(starsFor(9, thresholds)).toBe(0)
    expect(starsFor(10, thresholds)).toBe(1)
    expect(starsFor(19, thresholds)).toBe(1)
    expect(starsFor(20, thresholds)).toBe(2)
    expect(starsFor(29, thresholds)).toBe(2)
    expect(starsFor(30, thresholds)).toBe(3)
    expect(starsFor(100, thresholds)).toBe(3)
  })

  it('连败保护下调阈值且保持严格递增', () => {
    expect(scaleStarsForMercy([10, 20, 30])).toEqual([8, 16, 24])
    expect(scaleStarsForMercy([1, 3, 4])).toEqual([1, 2, 3])
    expect(scaleStarsForMercy([38, 75, 100])).toEqual([30, 60, 80])
    expect(scaleStarsForMercy([1, 2, 3])).toEqual([1, 2, 3])
    const scaled = scaleStarsForMercy([2, 4, 5])
    expect(scaled[0]).toBeLessThan(scaled[1])
    expect(scaled[1]).toBeLessThan(scaled[2])
  })

  it('阈值非法时按 0 星处理', () => {
    expect(starsFor(100, [10, 10, 30])).toBe(0)
    expect(starsFor(100, [])).toBe(0)
  })
})
