<template>
  <div v-if="grid && grid.length > 0" class="evidence">
    <div
      class="evidence-grid"
      :style="{ gridTemplateColumns: `repeat(${columnCount}, minmax(0, 1fr))` }"
    >
      <div
        v-for="cell in cells"
        :key="`${cell.row}-${cell.col}`"
        class="evidence-cell"
        :class="{ selected: isSelected(cell.row, cell.col) }"
      >
        <span class="evidence-char">{{ cell.char }}</span>
        <span v-if="orderOf(cell.row, cell.col) > 0" class="evidence-order">
          {{ orderOf(cell.row, cell.col) }}
        </span>
      </div>
    </div>
  </div>
  <el-alert
    v-else
    type="info"
    :closable="false"
    show-icon
    title="历史申请无网格快照，仅展示路径与来源"
  />
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { CellPos } from '@/types/api'

const props = defineProps<{
  grid: string[][] | null
  cells: CellPos[] | null
}>()

interface RenderCell {
  row: number
  col: number
  char: string
}

const columnCount = computed(() =>
  props.grid
    ? props.grid.reduce((max, row) => Math.max(max, row.length), 0)
    : 0,
)

const cells = computed<RenderCell[]>(() => {
  const grid = props.grid
  if (!grid) return []
  const result: RenderCell[] = []
  for (let row = 0; row < grid.length; row += 1) {
    const line = grid[row] ?? []
    for (let col = 0; col < line.length; col += 1) {
      result.push({ row, col, char: line[col] ?? '' })
    }
  }
  return result
})

const pathOrder = computed(() => {
  const map = new Map<string, number>()
  const path = props.cells ?? []
  path.forEach((cell, index) => {
    map.set(`${cell.row}-${cell.col}`, index + 1)
  })
  return map
})

function isSelected(row: number, col: number): boolean {
  return pathOrder.value.has(`${row}-${col}`)
}

function orderOf(row: number, col: number): number {
  return pathOrder.value.get(`${row}-${col}`) ?? 0
}
</script>

<style scoped>
.evidence-grid {
  display: grid;
  gap: 6px;
  max-width: 420px;
}

.evidence-cell {
  position: relative;
  aspect-ratio: 1 / 1;
  border-radius: 8px;
  background: #f2f4f7;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px solid #e4e7ed;
}

.evidence-cell.selected {
  background: #ecf5ff;
  border-color: #409eff;
  box-shadow: inset 0 0 0 1px #409eff;
}

.evidence-char {
  font-size: 22px;
  font-weight: 600;
}

.evidence-order {
  position: absolute;
  top: 2px;
  right: 4px;
  font-size: 11px;
  color: #409eff;
}
</style>
