<template>
  <div>
    <PageHeader
      title="客服工单"
      description="玩家工单排队、回复与内部备注；关闭后玩家无法继续回复。"
    >
      <template #actions>
        <el-button :loading="loading" @click="load">刷新</el-button>
      </template>
    </PageHeader>

    <div class="page-card">
      <el-tabs v-model="status" @tab-change="handleTabChange">
        <el-tab-pane label="待处理" name="open" />
        <el-tab-pane label="处理中" name="processing" />
        <el-tab-pane label="等待用户" name="waiting_user" />
        <el-tab-pane label="已关闭" name="closed" />
      </el-tabs>

      <div class="filter-bar">
        <el-select
          v-model="category"
          placeholder="分类"
          clearable
          style="width: 130px"
          @change="handleSearch"
        >
          <el-option
            v-for="(label, value) in TICKET_CATEGORY_LABELS"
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
          placeholder="主题关键字"
          clearable
          style="width: 200px"
          @keyup.enter="handleSearch"
          @clear="handleSearch"
        />
        <el-button type="primary" @click="handleSearch">查询</el-button>
        <el-button @click="resetFilters">重置</el-button>
      </div>

      <el-table v-loading="loading" :data="rows" size="small" empty-text="暂无工单">
        <el-table-column prop="id" label="ID" width="70" />
        <el-table-column prop="subject" label="主题" min-width="200" />
        <el-table-column label="用户" width="130">
          <template #default="{ row }">
            {{ row.userName || '未知' }}
            <span class="muted">#{{ row.userId }}</span>
          </template>
        </el-table-column>
        <el-table-column label="分类" width="100">
          <template #default="{ row }">{{ labelOf(TICKET_CATEGORY_LABELS, row.category) }}</template>
        </el-table-column>
        <el-table-column label="优先级" width="90">
          <template #default="{ row }">
            <el-tag size="small" :type="priorityTag(row.priority)">
              {{ labelOf(SUPPORT_PRIORITY_LABELS, row.priority) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="100">
          <template #default="{ row }">
            <el-tag size="small" :type="statusTag(row.status)">
              {{ labelOf(TICKET_STATUS_LABELS, row.status) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="消息" width="70">
          <template #default="{ row }">{{ row.messageCount }}</template>
        </el-table-column>
        <el-table-column label="接手人" width="100">
          <template #default="{ row }">{{ row.assigneeName || '-' }}</template>
        </el-table-column>
        <el-table-column label="最近更新" width="160">
          <template #default="{ row }">{{ formatDateTime(row.updatedAt) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="80" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openDetail(row.id)">处理</el-button>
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

    <el-drawer v-model="detailVisible" title="工单详情" size="600px">
      <template v-if="detail">
        <el-descriptions :column="2" border size="small">
          <el-descriptions-item label="主题" :span="2">{{ detail.subject }}</el-descriptions-item>
          <el-descriptions-item label="状态">
            <el-tag size="small" :type="statusTag(detail.status)">
              {{ labelOf(TICKET_STATUS_LABELS, detail.status) }}
            </el-tag>
          </el-descriptions-item>
          <el-descriptions-item label="分类">
            {{ labelOf(TICKET_CATEGORY_LABELS, detail.category) }}
          </el-descriptions-item>
          <el-descriptions-item label="用户">
            {{ detail.userName || '未知' }}（#{{ detail.userId }}）
          </el-descriptions-item>
          <el-descriptions-item label="手机号">
            {{ detail.userPhoneMasked || '-' }}
          </el-descriptions-item>
          <el-descriptions-item label="接手人">
            {{ detail.assigneeName || '-' }}
          </el-descriptions-item>
          <el-descriptions-item label="创建时间">
            {{ formatDateTime(detail.createdAt) }}
          </el-descriptions-item>
          <el-descriptions-item label="关闭时间">
            {{ formatDateTime(detail.closedAt) }}
          </el-descriptions-item>
        </el-descriptions>

        <div class="conversation">
          <div
            v-for="message in detail.messages"
            :key="message.id"
            class="message"
            :class="[message.senderType, { internal: message.internal }]"
          >
            <div class="message-head">
              <strong>{{ senderLabel(message) }}</strong>
              <span class="muted">{{ formatDateTime(message.createdAt) }}</span>
              <el-tag v-if="message.internal" size="small" type="warning">内部备注</el-tag>
            </div>
            <div class="message-body">{{ message.content }}</div>
          </div>
        </div>

        <div v-if="canHandle && detail.status !== 'closed'" class="reply-box">
          <el-input
            v-model="replyText"
            type="textarea"
            :rows="3"
            maxlength="2000"
            show-word-limit
            placeholder="回复玩家，或填写仅管理员可见的内部备注"
          />
          <div class="reply-actions">
            <el-switch v-model="internalNote" active-text="内部备注" />
            <el-button
              type="primary"
              :loading="acting"
              :disabled="replyText.trim().length === 0"
              @click="submitReply"
            >
              发送
            </el-button>
          </div>
        </div>

        <div v-if="canHandle" class="drawer-actions">
          <template v-if="detail.status !== 'closed'">
            <el-button :loading="acting" @click="take">接手</el-button>
            <el-button
              v-if="detail.status !== 'processing'"
              :loading="acting"
              @click="changeStatus('processing')"
            >
              标记处理中
            </el-button>
            <el-button
              v-if="detail.status !== 'waiting_user'"
              :loading="acting"
              @click="changeStatus('waiting_user')"
            >
              等待用户
            </el-button>
            <el-button type="danger" plain :loading="acting" @click="changeStatus('closed')">
              关闭工单
            </el-button>
          </template>
          <el-button v-else type="success" plain :loading="acting" @click="changeStatus('open')">
            重新打开
          </el-button>
        </div>
      </template>
    </el-drawer>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import PageHeader from '@/components/PageHeader.vue'
import { supportTicketApi } from '@/api/admin'
import { ApiError } from '@/api/client'
import { useAuthStore } from '@/stores/auth'
import {
  SUPPORT_PRIORITY_LABELS,
  SUPPORT_PRIORITY_TAGS,
  TICKET_CATEGORY_LABELS,
  TICKET_STATUS_LABELS,
  TICKET_STATUS_TAGS,
  formatDateTime,
  type TagType,
} from '@/utils/format'
import type {
  AdminTicketDetail,
  AdminTicketItem,
  AdminTicketMessage,
} from '@/types/api'

const auth = useAuthStore()
const canHandle = computed(() => auth.hasPermission('ticket.handle'))

const status = ref('open')
const category = ref('')
const priority = ref('')
const keyword = ref('')
const page = ref(1)
const pageSize = ref(20)
const total = ref(0)
const rows = ref<AdminTicketItem[]>([])
const loading = ref(false)

const detailVisible = ref(false)
const detail = ref<AdminTicketDetail | null>(null)
const acting = ref(false)
const replyText = ref('')
const internalNote = ref(false)

function labelOf(labels: Record<string, string>, value: string): string {
  return labels[value] ?? value
}

function statusTag(value: string): TagType {
  return TICKET_STATUS_TAGS[value] ?? 'info'
}

function priorityTag(value: string): TagType {
  return SUPPORT_PRIORITY_TAGS[value] ?? 'info'
}

function senderLabel(message: AdminTicketMessage): string {
  if (message.senderType === 'admin') return message.senderName || '客服'
  if (message.senderType === 'system') return '系统'
  return message.senderName || '用户'
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback
}

async function load(): Promise<void> {
  loading.value = true
  try {
    const result = await supportTicketApi.list({
      status: status.value || undefined,
      category: category.value || undefined,
      priority: priority.value || undefined,
      q: keyword.value.trim() || undefined,
      page: page.value,
      pageSize: pageSize.value,
    })
    rows.value = result.list
    total.value = result.total
  } catch (error) {
    ElMessage.error(errorText(error, '工单列表加载失败'))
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
  category.value = ''
  priority.value = ''
  keyword.value = ''
  page.value = 1
  void load()
}

async function openDetail(id: number): Promise<void> {
  try {
    detail.value = await supportTicketApi.detail(id)
    replyText.value = ''
    internalNote.value = false
    detailVisible.value = true
  } catch (error) {
    ElMessage.error(errorText(error, '工单详情加载失败'))
  }
}

async function take(): Promise<void> {
  if (!detail.value) return
  acting.value = true
  try {
    detail.value = await supportTicketApi.take(detail.value.id)
    ElMessage.success('已接手')
    await load()
  } catch (error) {
    ElMessage.error(errorText(error, '接手失败'))
  } finally {
    acting.value = false
  }
}

async function submitReply(): Promise<void> {
  if (!detail.value) return
  const content = replyText.value.trim()
  if (!content) return
  acting.value = true
  try {
    detail.value = await supportTicketApi.reply(detail.value.id, content, internalNote.value)
    replyText.value = ''
    internalNote.value = false
    ElMessage.success('已发送')
    await load()
  } catch (error) {
    ElMessage.error(errorText(error, '发送失败'))
  } finally {
    acting.value = false
  }
}

async function changeStatus(next: string): Promise<void> {
  if (!detail.value) return
  try {
    await ElMessageBox.confirm(
      `确认将工单状态改为「${labelOf(TICKET_STATUS_LABELS, next)}」？`,
      '修改工单状态',
      { type: 'warning', confirmButtonText: '确认', cancelButtonText: '取消' },
    )
  } catch {
    return
  }
  acting.value = true
  try {
    detail.value = await supportTicketApi.setStatus(detail.value.id, next)
    ElMessage.success('状态已更新')
    await load()
  } catch (error) {
    ElMessage.error(errorText(error, '状态更新失败'))
  } finally {
    acting.value = false
  }
}

onMounted(() => {
  void load()
})
</script>

<style scoped>
.conversation {
  margin-top: 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-height: 360px;
  overflow: auto;
  padding-right: 4px;
}

.message {
  border-radius: 8px;
  padding: 10px 12px;
  background: #f5f7fa;
  border: 1px solid #e4e7ed;
}

.message.admin {
  background: #ecf5ff;
  border-color: #c6e2ff;
}

.message.internal {
  background: #fdf6ec;
  border-color: #faecd8;
}

.message-head {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  margin-bottom: 4px;
}

.message-body {
  white-space: pre-wrap;
  line-height: 1.7;
  font-size: 13px;
}

.reply-box {
  margin-top: 16px;
}

.reply-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 10px;
}

.drawer-actions {
  display: flex;
  gap: 10px;
  margin-top: 20px;
  flex-wrap: wrap;
}
</style>
