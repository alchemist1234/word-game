<template>
  <div>
    <PageHeader
      title="举报处理"
      description="玩家举报队列：查看证据、接手、标记处理结果。处罚类动作将在用户限制能力上线后接入。"
    >
      <template #actions>
        <el-button :loading="loading" @click="load">刷新</el-button>
      </template>
    </PageHeader>

    <div class="page-card">
      <el-tabs v-model="status" @tab-change="handleTabChange">
        <el-tab-pane label="待处理" name="pending" />
        <el-tab-pane label="处理中" name="processing" />
        <el-tab-pane label="已处理" name="resolved" />
        <el-tab-pane label="已驳回" name="rejected" />
      </el-tabs>

      <div class="filter-bar">
        <el-select
          v-model="targetType"
          placeholder="举报对象"
          clearable
          style="width: 130px"
          @change="handleSearch"
        >
          <el-option
            v-for="(label, value) in REPORT_TARGET_LABELS"
            :key="value"
            :label="label"
            :value="value"
          />
        </el-select>
        <el-select
          v-model="priority"
          placeholder="优先级"
          clearable
          style="width: 120px"
          @change="handleSearch"
        >
          <el-option
            v-for="(label, value) in SUPPORT_PRIORITY_LABELS"
            :key="value"
            :label="label"
            :value="value"
          />
        </el-select>
        <el-input
          v-model="keyword"
          placeholder="目标 ID"
          clearable
          style="width: 180px"
          @keyup.enter="handleSearch"
          @clear="handleSearch"
        />
        <el-button type="primary" @click="handleSearch">查询</el-button>
        <el-button @click="resetFilters">重置</el-button>
      </div>

      <el-table v-loading="loading" :data="rows" size="small" empty-text="暂无举报">
        <el-table-column prop="id" label="ID" width="70" />
        <el-table-column label="目标" min-width="140">
          <template #default="{ row }">
            {{ labelOf(REPORT_TARGET_LABELS, row.targetType) }}
            <span class="mono">{{ row.targetId }}</span>
          </template>
        </el-table-column>
        <el-table-column label="理由" width="90">
          <template #default="{ row }">{{ labelOf(REPORT_REASON_LABELS, row.reason) }}</template>
        </el-table-column>
        <el-table-column label="举报人" width="120">
          <template #default="{ row }">
            {{ row.reporterName || '未知' }}
            <span class="muted">#{{ row.reporterId }}</span>
          </template>
        </el-table-column>
        <el-table-column label="优先级" width="90">
          <template #default="{ row }">
            <el-tag size="small" :type="priorityTag(row.priority)">
              {{ labelOf(SUPPORT_PRIORITY_LABELS, row.priority) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="90">
          <template #default="{ row }">
            <el-tag size="small" :type="statusTag(row.status)">
              {{ labelOf(REPORT_STATUS_LABELS, row.status) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="接手人" width="100">
          <template #default="{ row }">{{ row.assigneeName || '-' }}</template>
        </el-table-column>
        <el-table-column label="举报时间" width="160">
          <template #default="{ row }">{{ formatDateTime(row.createdAt) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="80" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openDetail(row.id)">查看</el-button>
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

    <el-drawer v-model="detailVisible" title="举报详情" size="560px">
      <template v-if="detail">
        <el-descriptions :column="1" border size="small">
          <el-descriptions-item label="状态">
            <el-tag size="small" :type="statusTag(detail.status)">
              {{ labelOf(REPORT_STATUS_LABELS, detail.status) }}
            </el-tag>
          </el-descriptions-item>
          <el-descriptions-item label="目标">
            {{ labelOf(REPORT_TARGET_LABELS, detail.targetType) }}
            <span class="mono">{{ detail.targetId }}</span>
          </el-descriptions-item>
          <el-descriptions-item label="理由">
            {{ labelOf(REPORT_REASON_LABELS, detail.reason) }}
          </el-descriptions-item>
          <el-descriptions-item label="举报人">
            {{ detail.reporterName || '未知' }}（#{{ detail.reporterId }}）
          </el-descriptions-item>
          <el-descriptions-item label="优先级">
            {{ labelOf(SUPPORT_PRIORITY_LABELS, detail.priority) }}
          </el-descriptions-item>
          <el-descriptions-item label="接手人">
            {{ detail.assigneeName || '-' }}
          </el-descriptions-item>
          <el-descriptions-item label="举报时间">
            {{ formatDateTime(detail.createdAt) }}
          </el-descriptions-item>
          <el-descriptions-item label="处理时间">
            {{ formatDateTime(detail.resolvedAt) }}
          </el-descriptions-item>
        </el-descriptions>

        <h4 class="section-title">举报内容</h4>
        <p class="detail-text">{{ detail.detail || '（未填写）' }}</p>

        <h4 class="section-title">证据</h4>
        <JsonViewer :value="detail.evidence" />

        <template v-if="detail.resolutionNote || detail.resolvedByName">
          <h4 class="section-title">处理结果</h4>
          <p class="detail-text">{{ detail.resolutionNote || '（无备注）' }}</p>
          <p class="muted small">处理人：{{ detail.resolvedByName || '-' }}</p>
        </template>

        <div
          v-if="canHandle && !['resolved', 'rejected'].includes(detail.status)"
          class="drawer-actions"
        >
          <el-button :loading="acting" @click="take">接手</el-button>
          <el-button type="success" :loading="acting" @click="openResolve('resolved')">
            标记已处理
          </el-button>
          <el-button type="danger" plain :loading="acting" @click="openResolve('rejected')">
            驳回
          </el-button>
        </div>
      </template>
    </el-drawer>

    <el-dialog v-model="resolveVisible" title="处理举报" width="440px">
      <el-form label-position="top">
        <el-form-item label="处理结果">
          <el-radio-group v-model="resolveStatus">
            <el-radio value="resolved">已处理</el-radio>
            <el-radio value="rejected">驳回</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="处理备注">
          <el-input
            v-model="resolveNote"
            type="textarea"
            :rows="3"
            maxlength="255"
            show-word-limit
            placeholder="记录已采取的措施或驳回原因（可选）"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="resolveVisible = false">取消</el-button>
        <el-button type="primary" :loading="acting" @click="submitResolve">确认</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import PageHeader from '@/components/PageHeader.vue'
import JsonViewer from '@/components/JsonViewer.vue'
import { reportApi } from '@/api/admin'
import { ApiError } from '@/api/client'
import { useAuthStore } from '@/stores/auth'
import {
  REPORT_REASON_LABELS,
  REPORT_STATUS_LABELS,
  REPORT_STATUS_TAGS,
  REPORT_TARGET_LABELS,
  SUPPORT_PRIORITY_LABELS,
  SUPPORT_PRIORITY_TAGS,
  formatDateTime,
  type TagType,
} from '@/utils/format'
import type { AdminReportDetail, AdminReportItem } from '@/types/api'

const auth = useAuthStore()
const canHandle = computed(() => auth.hasPermission('report.handle'))

const status = ref('pending')
const targetType = ref('')
const priority = ref('')
const keyword = ref('')
const page = ref(1)
const pageSize = ref(20)
const total = ref(0)
const rows = ref<AdminReportItem[]>([])
const loading = ref(false)

const detailVisible = ref(false)
const detail = ref<AdminReportDetail | null>(null)
const acting = ref(false)
const resolveVisible = ref(false)
const resolveStatus = ref<'resolved' | 'rejected'>('resolved')
const resolveNote = ref('')

function labelOf(labels: Record<string, string>, value: string): string {
  return labels[value] ?? value
}

function statusTag(value: string): TagType {
  return REPORT_STATUS_TAGS[value] ?? 'info'
}

function priorityTag(value: string): TagType {
  return SUPPORT_PRIORITY_TAGS[value] ?? 'info'
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback
}

async function load(): Promise<void> {
  loading.value = true
  try {
    const result = await reportApi.list({
      status: status.value || undefined,
      targetType: targetType.value || undefined,
      priority: priority.value || undefined,
      q: keyword.value.trim() || undefined,
      page: page.value,
      pageSize: pageSize.value,
    })
    rows.value = result.list
    total.value = result.total
  } catch (error) {
    ElMessage.error(errorText(error, '举报列表加载失败'))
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
  targetType.value = ''
  priority.value = ''
  keyword.value = ''
  page.value = 1
  void load()
}

async function openDetail(id: number): Promise<void> {
  try {
    detail.value = await reportApi.detail(id)
    detailVisible.value = true
  } catch (error) {
    ElMessage.error(errorText(error, '举报详情加载失败'))
  }
}

async function take(): Promise<void> {
  if (!detail.value) return
  acting.value = true
  try {
    detail.value = await reportApi.take(detail.value.id)
    ElMessage.success('已接手')
    await load()
  } catch (error) {
    ElMessage.error(errorText(error, '接手失败'))
  } finally {
    acting.value = false
  }
}

function openResolve(next: 'resolved' | 'rejected'): void {
  resolveStatus.value = next
  resolveNote.value = ''
  resolveVisible.value = true
}

async function submitResolve(): Promise<void> {
  if (!detail.value) return
  acting.value = true
  try {
    detail.value = await reportApi.resolve(
      detail.value.id,
      resolveStatus.value,
      resolveNote.value.trim() || undefined,
    )
    resolveVisible.value = false
    ElMessage.success('已保存处理结果')
    await load()
  } catch (error) {
    ElMessage.error(errorText(error, '处理失败'))
  } finally {
    acting.value = false
  }
}

onMounted(() => {
  void load()
})
</script>

<style scoped>
.section-title {
  margin: 16px 0 8px;
  font-size: 14px;
}

.detail-text {
  margin: 0;
  white-space: pre-wrap;
  line-height: 1.7;
}

.small {
  font-size: 12px;
}

.drawer-actions {
  display: flex;
  gap: 10px;
  margin-top: 20px;
  flex-wrap: wrap;
}
</style>
