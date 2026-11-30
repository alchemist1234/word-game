/**
 * 网格命中纯逻辑（core 层，可独立单测）
 * 行列分别按宽/高等分：board 非正方形（布局拉伸）时，
 * 格子视觉行高 = height/size，若用单一宽度 cs 算行索引会系统性偏差
 * （点击行上半部分被算到上方格子）
 */

export interface Rect {
  left: number
  top: number
  width: number
  height: number
}

export interface HitCell {
  row: number
  col: number
}

/**
 * 命中测试：给定棋盘矩形与网格大小，返回点击坐标命中的格子
 * @returns null 表示越界或矩形无效
 */
export function hitCell(
  rect: Rect,
  size: number,
  x: number,
  y: number,
): HitCell | null {
  if (size <= 0 || rect.width <= 0 || rect.height <= 0) return null
  // 列按宽度等分、行按高度等分（格子视觉尺寸由各自方向决定）
  const csW = rect.width / size
  const csH = rect.height / size
  const col = Math.floor((x - rect.left) / csW)
  const row = Math.floor((y - rect.top) / csH)
  if (row < 0 || row >= size || col < 0 || col >= size) return null
  return { row, col }
}

export interface Point {
  x: number
  y: number
}

/**
 * 快速滑动补格：返回从 from 到 to 线段经过的格子序列（按经过顺序去重）。
 * 只做几何采样，不判定方向/相邻/重复；调用方按当前已选路径逐格处理。
 */
export function cellsAlongSegment(
  rect: Rect,
  size: number,
  from: Point,
  to: Point,
): HitCell[] {
  if (size <= 0 || rect.width <= 0 || rect.height <= 0) return []
  const cellSize = Math.min(rect.width, rect.height) / size
  if (!Number.isFinite(cellSize) || cellSize <= 0) return []
  const step = Math.max(1, cellSize / 4)
  const dx = to.x - from.x
  const dy = to.y - from.y
  const distance = Math.sqrt(dx * dx + dy * dy)
  const count = Math.max(1, Math.ceil(distance / step))
  const result: HitCell[] = []
  for (let i = 1; i <= count; i++) {
    const t = i / count
    const cell = hitCell(rect, size, from.x + dx * t, from.y + dy * t)
    if (!cell) continue
    const prev = result[result.length - 1]
    if (!prev || prev.row !== cell.row || prev.col !== cell.col) {
      result.push(cell)
    }
  }
  return result
}
