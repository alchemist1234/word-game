<template>
  <div>
    <PageHeader
      title="收词审核"
      description="按词聚合展示玩家收录申请；通过后写入正式词库，驳回需填写原因。"
    >
      <template #actions>
        <el-button :loading="loading" @click="load">刷新</el-button>
      </template>
    </PageHeader>

    <div class="page-card">
      <el-tabs v-model="status" @tab-change="handleTabChange">
        <el-tab-pane
          v-for="tab in TABS"
          :key="tab.value"
          :label="tab.label"
          :name="tab.value"
        />
      </el-tabs>

      <div class="filter-bar">
        <el-input
          v-model="keyword"
          placeholder="搜索词"
          clearable
          style="width: 200px"
          @keyup.enter="handleSearch"
          @clear="handleSearch"
        />
        <el-date-picker
          v-model="dateRange"
          type="daterange"
          value-format="YYYY-MM-DD"
          start-placeholder="开始日期"
          end-placeholder="结束日期"
          range-separator="至"
          style="width: 260px"
          @change="handleSearch"
        />
        <el-button type="primary" @click="handleSearch">查询</el-button>
        <el-button @click="resetFilters">重置</el-button>
      </div>

      <el-table v-loading="loading" :data="rows" size="small" empty-text="当前条件下没有收词申请">
        <el-table-column label="词" width="120">
          <template #default="{ row }">
            <router-link class="word-link" :to="`/word-applies/${encodeURIComponent(row.word)}`">
              {{ row.word }}
            </router-link>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="140">
          <template #default="{ row }">
            <el-tag size="small" :type="statusTag(row.status)" effect="light">
              {{ statusLabel(row.status) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="supporters" label="申请人数" width="100" align="right" />
        <el-table-column prop="applicationCount" label="申请条数" width="100" align="right" />
        <el-table-column label="首次申请" min-width="150">
          <template #default="{ row }">{{ formatDateTime(row.firstAppliedAt) }}</template>
        </el-table-column>
        <el-table-column label="最近申请" min-width="150">
          <template #default="{ row }">{{ formatDateTime(row.lastAppliedAt) }}</template>
        </el-table-column>
        <el-table-column label="已入库" width="90" align="center">
          <template #default="{ row }">
            <el-tag v-if="row.inDictionary" size="small" type="success">在库</el-tag>
            <span v-else class="muted">-</span>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="180" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openDetail(row.word)">详情</el-button>
            <template v-if="canReview && isReviewable(row.status)">
              <el-button link type="success" @click="openApprove(row)">通过</el-button>
              <el-button link type="danger" @click="openReject(row)">驳回</el-button>
            </template>
          </template>
        </el-table-column>
      </el-table>

      <div class="table-footer">
        <el-pagination
          v-model:current-page="page"
          v-model:page-size="pageSize"
          :total="total"
          :page-sizes="[20, 50, 100]"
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
import { useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import PageHeader from '@/components/PageHeader.vue'
import { wordApplyApi } from '@/api/admin'
import { ApiError } from '@/api/client'
import { useAuthStore } from '@/stores/auth'
import {
  WORD_APPLY_STATUS_LABELS,
  WORD_APPLY_STATUS_TAGS,
  formatDateTime,
  type TagType,
} from '@/utils/format'
import type { WordApplyGroupItem, WordApplyReviewResult } from '@/types/api'

const TABS = [
  { label: '待审核', value: 'pending' },
  { label: '自动入库待复核', value: 'auto_merged' },
  { label: '已通过', value: 'approved' },
  { label: '已驳回', value: 'rejected' },
]

const router = useRouter()
const auth = useAuthStore()
const canReview = computed(() => auth.hasPermission('word_apply.review'))

const status = ref('pending')
const keyword = ref('')
const dateRange = ref<[string, string] | null>(null)
const page = ref(1)
const pageSize = ref(20)
const total = ref(0)
const rows = ref<WordApplyGroupItem[]>([])
const loading = ref(false)

function statusLabel(value: string): string {
  return WORD_APPLY_STATUS_LABELS[value] ?? value
}

function statusTag(value: string): TagType {
  return WORD_APPLY_STATUS_TAGS[value] ?? 'info'
}

function isReviewable(value: string): boolean {
  return value === 'pending' || value === 'auto_merged'
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback
}

async function load(): Promise<void> {
  loading.value = true
  try {
    const result = await wordApplyApi.list({
      status: status.value,
      q: keyword.value.trim() || undefined,
      dateFrom: dateRange.value?.[0],
      dateTo: dateRange.value?.[1],
      page: page.value,
      pageSize: pageSize.value,
    })
    // 当前页为空时回退上一页（删/审完最后一条的场景）
    if (result.list.length === 0 && result.total > 0 && page.value > 1) {
      page.value -= 1
      loading.value = false
      await load()
      return
    }
    rows.value = result.list
    total.value = result.total
  } catch (error) {
    ElMessage.error(errorText(error, '收词列表加载失败'))
  } finally {
    loading.value = false
  }
}

function handleTabChange(): void {
  page.value = 1
  void load()
}

function handleSearch(): void {
  page.value = 1
  void load()
}

function handleSizeChange(): void {
  page.value = 1
  void load()
}

function resetFilters(): void {
  keyword.value = ''
  dateRange.value = null
  page.value = 1
  void load()
}

function openDetail(word: string): void {
  void router.push({ name: 'word-apply-detail', params: { word } })
}

function notifyResult(result: WordApplyReviewResult, action: 'approve' | 'reject'): void {
  if (result.idempotent) {
    ElMessage.info('该状态已处理，无需重复操作')
    return
  }
  if (action === 'approve') {
    ElMessage.success(
      result.dictionaryCreated ? '已通过并写入词库' : '已通过（词库中已存在该词，保留原词条）',
    )
  } else {
    ElMessage.success(
      result.dictionaryDeleted ? '已驳回并移除玩家推荐词条' : '已驳回',
    )
  }
  if (result.refreshWarning) {
    ElMessage.warning('状态已保存，但词库缓存刷新失败，请在词库页手动重建缓存')
  }
}

async function openApprove(row: WordApplyGroupItem): Promise<void> {
  let note = ''
  try {
    const result = await ElMessageBox.prompt(
      `通过后将把「${row.word}」写入正式词库（若已存在则保留原词条）。`,
      `通过「${row.word}」`,
      {
        confirmButtonText: '确认通过',
        cancelButtonText: '取消',
        inputPlaceholder: '审核备注（可选，最多 255 字）',
        inputValidator: (value: string) => value.length <= 255 || '备注最多 255 字',
        type: 'warning',
      },
    )
    note = result.value.trim()
  } catch {
    return
  }
  try {
    const result = await wordApplyApi.approve(row.word, note || undefined)
    notifyResult(result, 'approve')
    await load()
  } catch (error) {
    ElMessage.error(errorText(error, '审核通过失败'))
  }
}

async function openReject(row: WordApplyGroupItem): Promise<void> {
  let note = ''
  try {
    const result = await ElMessageBox.prompt(
      `驳回后不会写入词库；若为自动入库词，将移除 tags=player-suggest 的词条。`,
      `驳回「${row.word}」`,
      {
        confirmButtonText: '确认驳回',
        cancelButtonText: '取消',
        inputPlaceholder: '驳回原因（必填，最多 255 字）',
        inputValidator: (value: string) => {
          const trimmed = value.trim()
          if (trimmed.length === 0) return '请填写驳回原因'
          return trimmed.length <= 255 || '原因最多 255 字'
        },
        type: 'warning',
      },
    )
    note = result.value.trim()
  } catch {
    return
  }
  try {
    const result = await wordApplyApi.reject(row.word, note)
    notifyResult(result, 'reject')
    await load()
  } catch (error) {
    ElMessage.error(errorText(error, '驳回失败'))
  }
}

onMounted(() => {
  void load()
})
</script>

<style scoped>
.word-link {
  font-weight: 600;
  letter-spacing: 1px;
}
</style>
