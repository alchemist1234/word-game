<template>
  <div>
    <PageHeader
      title="审计日志"
      description="只读、只追加；before/after 已脱敏（凭据字段遮蔽、手机号中间四位隐藏）。"
    >
      <template #actions>
        <el-button :loading="loading" @click="load">刷新</el-button>
      </template>
    </PageHeader>

    <div class="page-card">
      <div class="filter-bar">
        <el-input
          v-model="adminId"
          placeholder="管理员 ID"
          clearable
          style="width: 130px"
          @keyup.enter="handleSearch"
          @clear="handleSearch"
        />
        <el-select
          v-model="action"
          placeholder="动作"
          clearable
          filterable
          allow-create
          style="width: 220px"
          @change="handleSearch"
        >
          <el-option v-for="item in AUDIT_ACTION_OPTIONS" :key="item" :label="item" :value="item" />
        </el-select>
        <el-select
          v-model="targetType"
          placeholder="目标类型"
          clearable
          style="width: 150px"
          @change="handleSearch"
        >
          <el-option v-for="item in AUDIT_TARGET_OPTIONS" :key="item" :label="item" :value="item" />
        </el-select>
        <el-input
          v-model="targetId"
          placeholder="目标 ID"
          clearable
          style="width: 150px"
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

      <el-table v-loading="loading" :data="rows" size="small" empty-text="暂无审计记录" row-key="id">
        <el-table-column type="expand">
          <template #default="{ row }">
            <div class="audit-detail">
              <div class="audit-detail-col">
                <h4>before</h4>
                <JsonViewer :value="row.before" />
              </div>
              <div class="audit-detail-col">
                <h4>after</h4>
                <JsonViewer :value="row.after" />
              </div>
              <div class="audit-detail-col">
                <h4>请求信息</h4>
                <p><span class="muted">IP：</span>{{ row.ip || '-' }}</p>
                <p><span class="muted">User-Agent：</span>{{ row.userAgent || '-' }}</p>
                <p><span class="muted">备注：</span>{{ row.note || '-' }}</p>
              </div>
            </div>
          </template>
        </el-table-column>
        <el-table-column label="时间" width="165">
          <template #default="{ row }">{{ formatDateTime(row.createdAt) }}</template>
        </el-table-column>
        <el-table-column label="操作人" width="150">
          <template #default="{ row }">
            {{ row.actorName }}
            <span v-if="row.adminId === null" class="muted">（未认证）</span>
          </template>
        </el-table-column>
        <el-table-column prop="action" label="动作" min-width="200" />
        <el-table-column label="目标" min-width="200">
          <template #default="{ row }">
            <span class="muted">{{ row.targetType || '-' }}</span>
            <span v-if="row.targetId"> · {{ row.targetId }}</span>
          </template>
        </el-table-column>
        <el-table-column label="备注" min-width="180">
          <template #default="{ row }">{{ row.note || '-' }}</template>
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
import { onMounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import PageHeader from '@/components/PageHeader.vue'
import JsonViewer from '@/components/JsonViewer.vue'
import { auditApi } from '@/api/admin'
import { ApiError } from '@/api/client'
import {
  AUDIT_ACTION_OPTIONS,
  AUDIT_TARGET_OPTIONS,
  formatDateTime,
} from '@/utils/format'
import type { AuditLogItem } from '@/types/api'

const adminId = ref('')
const action = ref('')
const targetType = ref('')
const targetId = ref('')
const dateRange = ref<[string, string] | null>(null)
const page = ref(1)
const pageSize = ref(20)
const total = ref(0)
const rows = ref<AuditLogItem[]>([])
const loading = ref(false)

function errorText(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback
}

async function load(): Promise<void> {
  loading.value = true
  try {
    const parsedAdminId = Number.parseInt(adminId.value, 10)
    const result = await auditApi.list({
      adminId: Number.isInteger(parsedAdminId) && parsedAdminId > 0 ? parsedAdminId : undefined,
      action: action.value.trim() || undefined,
      targetType: targetType.value || undefined,
      targetId: targetId.value.trim() || undefined,
      dateFrom: dateRange.value?.[0],
      dateTo: dateRange.value?.[1],
      page: page.value,
      pageSize: pageSize.value,
    })
    rows.value = result.list
    total.value = result.total
  } catch (error) {
    ElMessage.error(errorText(error, '审计日志加载失败'))
  } finally {
    loading.value = false
  }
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
  adminId.value = ''
  action.value = ''
  targetType.value = ''
  targetId.value = ''
  dateRange.value = null
  page.value = 1
  void load()
}

onMounted(() => {
  void load()
})
</script>

<style scoped>
.audit-detail {
  display: flex;
  gap: 20px;
  flex-wrap: wrap;
  padding: 8px 12px;
}

.audit-detail-col {
  flex: 1 1 280px;
  min-width: 240px;
}

.audit-detail-col h4 {
  margin: 0 0 8px;
  font-size: 13px;
  color: var(--admin-text-muted);
}

.audit-detail-col p {
  margin: 0 0 6px;
  font-size: 13px;
  word-break: break-all;
}
</style>
