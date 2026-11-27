<template>
  <div>
    <PageHeader
      title="运营看板"
      description="数据来自现有业务表（用户/收词/对局/图鉴/每日挑战），不含登录留存等行为分析。"
    >
      <template #actions>
        <el-button :loading="loading" @click="loadAll">刷新</el-button>
      </template>
    </PageHeader>

    <div v-loading="loading" class="stat-grid">
      <div v-for="card in cards" :key="card.label" class="stat-card">
        <div class="stat-label">{{ card.label }}</div>
        <div class="stat-value">{{ card.value }}</div>
        <div v-if="card.hint" class="stat-hint">{{ card.hint }}</div>
      </div>
    </div>

    <div class="page-card trend-card">
      <div class="card-head">
        <div>
          <h3>趋势</h3>
          <span class="muted">按 CST 自然日聚合（Asia/Shanghai）</span>
        </div>
        <el-radio-group v-model="trendDays" size="small" @change="loadTrends">
          <el-radio-button :value="7">7 天</el-radio-button>
          <el-radio-button :value="30">30 天</el-radio-button>
        </el-radio-group>
      </div>
      <div ref="chartEl" class="trend-chart" />
      <el-empty v-if="!trendLoading && trendEmpty" description="暂无趋势数据" :image-size="72" />
    </div>

    <div class="two-columns">
      <div class="page-card">
        <div class="card-head">
          <div>
            <h3>最近待审</h3>
            <span class="muted">按最近申请时间倒序</span>
          </div>
          <el-button link type="primary" @click="router.push('/word-applies')">
            查看全部
          </el-button>
        </div>
        <el-table :data="pendingRows" size="small" empty-text="暂无待审词">
          <el-table-column prop="word" label="词" width="110">
            <template #default="{ row }">
              <span class="word-cell">{{ row.word }}</span>
            </template>
          </el-table-column>
          <el-table-column prop="supporters" label="支持" width="70" />
          <el-table-column label="最近申请" min-width="140">
            <template #default="{ row }">{{ formatDateTime(row.lastAppliedAt) }}</template>
          </el-table-column>
          <el-table-column label="操作" width="70">
            <template #default="{ row }">
              <el-button link type="primary" @click="openWord(row.word)">审核</el-button>
            </template>
          </el-table-column>
        </el-table>
      </div>

      <div class="page-card">
        <div class="card-head">
          <div>
            <h3>最近审计</h3>
            <span class="muted">最近 5 条管理端操作</span>
          </div>
          <el-button
            v-if="auth.hasPermission('audit.read')"
            link
            type="primary"
            @click="router.push('/audit-logs')"
          >
            查看全部
          </el-button>
        </div>
        <el-table :data="auditRows" size="small" empty-text="暂无审计记录">
          <el-table-column label="时间" width="150">
            <template #default="{ row }">{{ formatDateTime(row.createdAt) }}</template>
          </el-table-column>
          <el-table-column prop="actorName" label="操作人" width="90" />
          <el-table-column prop="action" label="动作" min-width="150" />
        </el-table>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import * as echarts from 'echarts/core'
import { LineChart } from 'echarts/charts'
import {
  GridComponent,
  LegendComponent,
  TooltipComponent,
} from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import type { EChartsCoreOption } from 'echarts/core'
import PageHeader from '@/components/PageHeader.vue'
import { auditApi, dashboardApi, wordApplyApi } from '@/api/admin'
import { ApiError } from '@/api/client'
import { useAuthStore } from '@/stores/auth'
import { formatDateTime } from '@/utils/format'
import type {
  AuditLogItem,
  DashboardSummary,
  DashboardTrendItem,
  WordApplyGroupItem,
} from '@/types/api'

echarts.use([LineChart, GridComponent, LegendComponent, TooltipComponent, CanvasRenderer])

const router = useRouter()
const auth = useAuthStore()

const loading = ref(false)
const trendLoading = ref(false)
const trendDays = ref(7)
const trendItems = ref<DashboardTrendItem[]>([])
const pendingRows = ref<WordApplyGroupItem[]>([])
const auditRows = ref<AuditLogItem[]>([])
const summary = ref<DashboardSummary | null>(null)
const chartEl = ref<HTMLDivElement | null>(null)
let chart: ReturnType<typeof echarts.init> | null = null

const trendEmpty = computed(
  () => trendItems.value.every((item) => totalOf(item) === 0),
)

const cards = computed(() => {
  const data = summary.value
  if (!data) return []
  return [
    { label: '用户总数', value: data.usersTotal, hint: 'users' },
    { label: '今日新增用户', value: data.usersToday, hint: 'CST 当日' },
    { label: '近 7 日新增', value: data.users7d, hint: '含今日' },
    { label: '图鉴收集词数', value: data.collectedWords, hint: 'user_found_words' },
    { label: '词库总量', value: data.dictionaryTotal, hint: 'dictionary' },
    { label: '待审词数', value: data.wordApplyPending, hint: 'pending（去重）' },
    { label: '自动入库待复核', value: data.wordApplyAutoMerged, hint: 'auto_merged' },
    { label: '今日对局', value: data.matchesToday, hint: '已结束' },
    { label: '今日每日挑战', value: data.dailyAttemptsToday, hint: 'daily_attempts' },
  ]
})

function totalOf(item: DashboardTrendItem): number {
  return (
    item.newUsers +
    item.wordApplies +
    item.matches +
    item.foundWords +
    item.dailyAttempts
  )
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback
}

async function loadSummary(): Promise<void> {
  summary.value = await dashboardApi.summary()
}

async function loadLists(): Promise<void> {
  const [pending, audits] = await Promise.all([
    wordApplyApi.list({ status: 'pending', page: 1, pageSize: 5 }),
    auth.hasPermission('audit.read')
      ? auditApi.list({ page: 1, pageSize: 5 })
      : Promise.resolve({ list: [], total: 0, page: 1, pageSize: 5 }),
  ])
  pendingRows.value = pending.list
  auditRows.value = audits.list
}

async function loadTrends(): Promise<void> {
  trendLoading.value = true
  try {
    const result = await dashboardApi.trends(trendDays.value)
    trendItems.value = result.items
    await nextTick()
    renderChart()
  } catch (error) {
    ElMessage.error(errorText(error, '趋势数据加载失败'))
  } finally {
    trendLoading.value = false
  }
}

function renderChart(): void {
  if (!chartEl.value) return
  if (!chart) chart = echarts.init(chartEl.value)
  chart.resize()
  const dates = trendItems.value.map((item) => item.date.slice(5))
  const series = [
    { name: '新增用户', key: 'newUsers' as const, color: '#2b6cb0' },
    { name: '收词申请', key: 'wordApplies' as const, color: '#d69e2e' },
    { name: '对局数', key: 'matches' as const, color: '#38a169' },
    { name: '图鉴新增', key: 'foundWords' as const, color: '#805ad5' },
    { name: '每日挑战', key: 'dailyAttempts' as const, color: '#e53e3e' },
  ]
  const option: EChartsCoreOption = {
    grid: { left: 40, right: 24, top: 40, bottom: 32 },
    tooltip: { trigger: 'axis' },
    legend: { top: 0, itemWidth: 12, itemHeight: 8 },
    xAxis: {
      type: 'category',
      data: dates,
      axisTick: { show: false },
      axisLine: { lineStyle: { color: '#dcdfe6' } },
    },
    yAxis: {
      type: 'value',
      minInterval: 1,
      splitLine: { lineStyle: { color: '#f0f2f5' } },
    },
    series: series.map((item) => ({
      name: item.name,
      type: 'line',
      smooth: true,
      showSymbol: false,
      data: trendItems.value.map((trend) => trend[item.key]),
      lineStyle: { width: 2, color: item.color },
      itemStyle: { color: item.color },
    })),
  }
  chart.setOption(option, true)
}

async function loadAll(): Promise<void> {
  loading.value = true
  try {
    await Promise.all([loadSummary(), loadLists(), loadTrends()])
  } catch (error) {
    ElMessage.error(errorText(error, '看板数据加载失败'))
  } finally {
    loading.value = false
  }
}

function openWord(word: string): void {
  void router.push({ name: 'word-apply-detail', params: { word } })
}

function handleResize(): void {
  chart?.resize()
}

onMounted(() => {
  void loadAll()
  window.addEventListener('resize', handleResize)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', handleResize)
  chart?.dispose()
  chart = null
})
</script>

<style scoped>
.stat-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
  gap: 12px;
  margin-bottom: 16px;
}

.stat-card {
  background: #fff;
  border-radius: 8px;
  padding: 16px;
  box-shadow: 0 1px 3px rgb(31 45 61 / 8%);
}

.stat-label {
  color: var(--admin-text-muted);
  font-size: 13px;
}

.stat-value {
  font-size: 26px;
  font-weight: 600;
  margin-top: 6px;
  font-variant-numeric: tabular-nums;
}

.stat-hint {
  color: #b1b6bd;
  font-size: 11px;
  margin-top: 4px;
}

.trend-card {
  margin-bottom: 16px;
}

.card-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}

.card-head h3 {
  margin: 0;
  font-size: 15px;
}

.card-head .muted {
  font-size: 12px;
}

.trend-chart {
  width: 100%;
  height: 280px;
}

.two-columns {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(360px, 1fr));
  gap: 16px;
}

.two-columns .page-card + .page-card {
  margin-top: 0;
}

@media (max-width: 600px) {
  .two-columns {
    grid-template-columns: 1fr;
  }
}
</style>
