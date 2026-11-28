<template>
  <div>
    <PageHeader
      title="经济审批"
      description="超过阈值的货币/体力调整会进入待复核队列，需另一位管理员批准后才会入账。"
    >
      <template #actions>
        <el-button :loading="loading" @click="load">刷新</el-button>
      </template>
    </PageHeader>

    <div class="page-card">
      <el-table v-loading="loading" :data="rows" size="small" empty-text="没有待复核的调整">
        <el-table-column prop="id" label="流水号" width="90" />
        <el-table-column label="玩家" width="150">
          <template #default="{ row }">
            {{ row.nickname || '未知' }}
            <span class="muted">#{{ row.userId }}</span>
          </template>
        </el-table-column>
        <el-table-column label="调整" width="140">
          <template #default="{ row }">
            <span :class="row.delta > 0 ? 'positive' : 'negative'">
              {{ row.delta > 0 ? '+' : '' }}{{ row.delta }}
            </span>
            {{ labelOf(LEDGER_CURRENCY_LABELS, row.currency) }}
          </template>
        </el-table-column>
        <el-table-column label="调整后余额" width="120">
          <template #default="{ row }">{{ row.balanceAfter }}</template>
        </el-table-column>
        <el-table-column prop="reason" label="原因" min-width="180" />
        <el-table-column label="发起人" width="110">
          <template #default="{ row }">{{ row.operatorName || '-' }}</template>
        </el-table-column>
        <el-table-column label="发起时间" width="160">
          <template #default="{ row }">{{ formatDateTime(row.createdAt) }}</template>
        </el-table-column>
        <el-table-column v-if="canApprove" label="操作" width="150" fixed="right">
          <template #default="{ row }">
            <el-button link type="success" :loading="actingId === row.id" @click="approve(row)">
              批准
            </el-button>
            <el-button link type="danger" :disabled="actingId === row.id" @click="reject(row)">
              驳回
            </el-button>
          </template>
        </el-table-column>
      </el-table>

      <div class="table-footer">
        <el-pagination
          v-model:current-page="page"
          v-model:page-size="pageSize"
          :total="total"
          :page-sizes="[20, 50]"
          layout="total, sizes, prev, pager, next"
          @current-change="load"
          @size-change="handleSizeChange"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import PageHeader from '@/components/PageHeader.vue'
import { economyApi } from '@/api/admin'
import { ApiError } from '@/api/client'
import { useAuthStore } from '@/stores/auth'
import { LEDGER_CURRENCY_LABELS, formatDateTime } from '@/utils/format'
import type { LedgerItem } from '@/types/api'

const auth = useAuthStore()
const canApprove = computed(() => auth.hasPermission('economy.approve_large'))

const rows = ref<LedgerItem[]>([])
const total = ref(0)
const page = ref(1)
const pageSize = ref(20)
const loading = ref(false)
const actingId = ref<number | null>(null)

function labelOf(labels: Record<string, string>, value: string): string {
  return labels[value] ?? value
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback
}

async function load(): Promise<void> {
  loading.value = true
  try {
    const result = await economyApi.pending({ page: page.value, pageSize: pageSize.value })
    rows.value = result.list
    total.value = result.total
  } catch (error) {
    ElMessage.error(errorText(error, '待复核列表加载失败'))
  } finally {
    loading.value = false
  }
}

function handleSizeChange(): void {
  page.value = 1
  void load()
}

async function approve(row: LedgerItem): Promise<void> {
  try {
    await ElMessageBox.confirm(
      `确认批准该笔调整（${row.delta > 0 ? '+' : ''}${row.delta} ${labelOf(LEDGER_CURRENCY_LABELS, row.currency)}）？批准后立即入账。`,
      '批准调整',
      { type: 'warning', confirmButtonText: '确认批准', cancelButtonText: '取消' },
    )
  } catch {
    return
  }
  actingId.value = row.id
  try {
    await economyApi.approve(row.id)
    ElMessage.success('已批准并入账')
    await load()
  } catch (error) {
    ElMessage.error(errorText(error, '批准失败'))
  } finally {
    actingId.value = null
  }
}

async function reject(row: LedgerItem): Promise<void> {
  let note = ''
  try {
    const result = await ElMessageBox.prompt('可填写驳回原因（可选）', '驳回调整', {
      confirmButtonText: '确认驳回',
      cancelButtonText: '取消',
      inputPlaceholder: '驳回原因',
      inputValidator: (value: string) => value.length <= 255 || '最多 255 字',
    })
    note = result.value.trim()
  } catch {
    return
  }
  actingId.value = row.id
  try {
    await economyApi.reject(row.id, note || undefined)
    ElMessage.success('已驳回')
    await load()
  } catch (error) {
    ElMessage.error(errorText(error, '驳回失败'))
  } finally {
    actingId.value = null
  }
}

onMounted(() => {
  void load()
})
</script>

<style scoped>
.positive {
  color: #67c23a;
  font-weight: 600;
}

.negative {
  color: #f56c6c;
  font-weight: 600;
}
</style>
