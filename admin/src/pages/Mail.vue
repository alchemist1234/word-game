<template>
  <div>
    <PageHeader
      title="游戏内邮件"
      description="发送全服或指定玩家邮件；奖励领取后统一记入经济流水。定时邮件每分钟检查一次。"
    >
      <template #actions>
        <el-button type="primary" @click="openCreate">新建邮件</el-button>
        <el-button :loading="loading" @click="load">刷新</el-button>
      </template>
    </PageHeader>

    <div class="page-card">
      <div class="filter-bar">
        <el-select
          v-model="status"
          placeholder="状态"
          clearable
          style="width: 130px"
          @change="handleSearch"
        >
          <el-option
            v-for="(label, value) in MAIL_STATUS_LABELS"
            :key="value"
            :label="label"
            :value="value"
          />
        </el-select>
        <el-input
          v-model="keyword"
          placeholder="标题关键字"
          clearable
          style="width: 200px"
          @keyup.enter="handleSearch"
          @clear="handleSearch"
        />
        <el-button type="primary" @click="handleSearch">查询</el-button>
        <el-button @click="resetFilters">重置</el-button>
      </div>

      <el-table v-loading="loading" :data="rows" size="small" empty-text="暂无邮件">
        <el-table-column prop="id" label="ID" width="70" />
        <el-table-column prop="title" label="标题" min-width="180" />
        <el-table-column label="状态" width="90">
          <template #default="{ row }">
            <el-tag size="small" :type="statusTag(row.status)">
              {{ labelOf(MAIL_STATUS_LABELS, row.status) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="受众" width="120">
          <template #default="{ row }">
            {{ row.audience.type === 'all' ? '全服' : `玩家 #${row.audience.userId}` }}
          </template>
        </el-table-column>
        <el-table-column label="奖励" width="150">
          <template #default="{ row }">{{ rewardText(row.reward) }}</template>
        </el-table-column>
        <el-table-column label="投递/已读/领取" width="140">
          <template #default="{ row }">
            {{ row.deliveryCount }} / {{ row.readCount }} / {{ row.claimedCount }}
          </template>
        </el-table-column>
        <el-table-column label="定时" width="160">
          <template #default="{ row }">{{ formatDateTime(row.scheduledAt) }}</template>
        </el-table-column>
        <el-table-column label="创建时间" width="160">
          <template #default="{ row }">{{ formatDateTime(row.createdAt) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="200" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openView(row)">查看</el-button>
            <template v-if="row.status === 'draft' || row.status === 'scheduled'">
              <el-button link type="primary" @click="openEdit(row)">编辑</el-button>
              <el-button link type="success" @click="send(row)">发送</el-button>
              <el-button link type="danger" @click="cancel(row)">取消</el-button>
            </template>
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

    <el-dialog
      v-model="dialogVisible"
      :title="readonly ? '邮件详情' : editingId ? '编辑邮件' : '新建邮件'"
      width="640px"
      :close-on-click-modal="false"
    >
      <el-form label-position="top" :disabled="readonly">
        <el-form-item label="标题">
          <el-input v-model="form.title" maxlength="128" show-word-limit />
        </el-form-item>
        <el-form-item label="正文">
          <el-input v-model="form.body" type="textarea" :rows="5" maxlength="5000" show-word-limit />
        </el-form-item>
        <el-form-item label="受众">
          <el-radio-group v-model="form.audienceType">
            <el-radio value="all">全服</el-radio>
            <el-radio value="user">指定玩家</el-radio>
          </el-radio-group>
          <el-input-number
            v-if="form.audienceType === 'user'"
            v-model="form.userId"
            :min="1"
            :controls="false"
            placeholder="玩家 ID"
            class="user-id"
          />
        </el-form-item>
        <el-form-item label="奖励（留空不发放）">
          <div class="reward-row">
            <span>金币</span>
            <el-input-number v-model="form.coins" :min="0" :max="10000000" />
            <span>钻石</span>
            <el-input-number v-model="form.diamonds" :min="0" :max="1000000" />
            <span>体力</span>
            <el-input-number v-model="form.stamina" :min="0" :max="5" />
          </div>
        </el-form-item>
        <el-form-item label="定时发送（留空为草稿，需手动发送）">
          <el-date-picker
            v-model="form.scheduledAt"
            type="datetime"
            value-format="YYYY-MM-DDTHH:mm:ss"
            placeholder="选择时间"
            style="width: 100%"
          />
        </el-form-item>
        <el-form-item label="过期时间（可选）">
          <el-date-picker
            v-model="form.expiresAt"
            type="datetime"
            value-format="YYYY-MM-DDTHH:mm:ss"
            placeholder="过期后不可领取"
            style="width: 100%"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialogVisible = false">关闭</el-button>
        <el-button v-if="!readonly" type="primary" :loading="submitting" @click="submit">
          保存
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import PageHeader from '@/components/PageHeader.vue'
import { mailApi } from '@/api/admin'
import { ApiError } from '@/api/client'
import {
  LEDGER_CURRENCY_LABELS,
  MAIL_STATUS_LABELS,
  MAIL_STATUS_TAGS,
  formatDateTime,
  type TagType,
} from '@/utils/format'
import type { AdminMailItem, MailReward } from '@/types/api'

const rows = ref<AdminMailItem[]>([])
const total = ref(0)
const page = ref(1)
const pageSize = ref(20)
const status = ref('')
const keyword = ref('')
const loading = ref(false)

const dialogVisible = ref(false)
const readonly = ref(false)
const editingId = ref<number | null>(null)
const submitting = ref(false)
const form = reactive({
  title: '',
  body: '',
  audienceType: 'all' as 'all' | 'user',
  userId: 1,
  coins: 0,
  diamonds: 0,
  stamina: 0,
  scheduledAt: '',
  expiresAt: '',
})

function labelOf(labels: Record<string, string>, value: string): string {
  return labels[value] ?? value
}

function statusTag(value: string): TagType {
  return MAIL_STATUS_TAGS[value] ?? 'info'
}

function rewardText(reward: MailReward | null): string {
  if (!reward) return '-'
  return (['coins', 'diamonds', 'stamina'] as const)
    .filter((key) => (reward[key] ?? 0) > 0)
    .map((key) => `${labelOf(LEDGER_CURRENCY_LABELS, key)} ${reward[key]}`)
    .join(' / ') || '-'
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback
}

async function load(): Promise<void> {
  loading.value = true
  try {
    const result = await mailApi.list({
      status: status.value || undefined,
      q: keyword.value.trim() || undefined,
      page: page.value,
      pageSize: pageSize.value,
    })
    rows.value = result.list
    total.value = result.total
  } catch (error) {
    ElMessage.error(errorText(error, '邮件列表加载失败'))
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
  status.value = ''
  keyword.value = ''
  page.value = 1
  void load()
}

function resetForm(): void {
  form.title = ''
  form.body = ''
  form.audienceType = 'all'
  form.userId = 1
  form.coins = 0
  form.diamonds = 0
  form.stamina = 0
  form.scheduledAt = ''
  form.expiresAt = ''
}

function openCreate(): void {
  editingId.value = null
  readonly.value = false
  resetForm()
  dialogVisible.value = true
}

async function openEdit(row: AdminMailItem): Promise<void> {
  try {
    const detail = await mailApi.detail(row.id)
    editingId.value = detail.id
    readonly.value = false
    form.title = detail.title
    form.body = detail.body
    form.audienceType = detail.audience.type === 'user' ? 'user' : 'all'
    form.userId = detail.audience.type === 'user' ? detail.audience.userId : 1
    form.coins = detail.reward?.coins ?? 0
    form.diamonds = detail.reward?.diamonds ?? 0
    form.stamina = detail.reward?.stamina ?? 0
    form.scheduledAt = detail.scheduledAt ?? ''
    form.expiresAt = detail.expiresAt ?? ''
    dialogVisible.value = true
  } catch (error) {
    ElMessage.error(errorText(error, '加载邮件失败'))
  }
}

async function openView(row: AdminMailItem): Promise<void> {
  await openEdit(row)
  readonly.value = true
}

function buildPayload(): Record<string, unknown> {
  const reward: MailReward = {}
  if (form.coins > 0) reward.coins = form.coins
  if (form.diamonds > 0) reward.diamonds = form.diamonds
  if (form.stamina > 0) reward.stamina = form.stamina
  return {
    title: form.title.trim(),
    body: form.body.trim(),
    audienceType: form.audienceType,
    userId: form.audienceType === 'user' ? form.userId : undefined,
    reward: Object.keys(reward).length > 0 ? reward : undefined,
    scheduledAt: form.scheduledAt || undefined,
    expiresAt: form.expiresAt || undefined,
  }
}

async function submit(): Promise<void> {
  if (form.title.trim().length === 0 || form.body.trim().length === 0) {
    ElMessage.warning('标题和正文不能为空')
    return
  }
  if (form.audienceType === 'user' && form.userId <= 0) {
    ElMessage.warning('请填写收件玩家 ID')
    return
  }
  submitting.value = true
  try {
    if (editingId.value) {
      await mailApi.update(editingId.value, buildPayload())
      ElMessage.success('邮件已更新')
    } else {
      await mailApi.create(buildPayload() as { title: string; body: string })
      ElMessage.success('邮件草稿已创建')
    }
    dialogVisible.value = false
    await load()
  } catch (error) {
    ElMessage.error(errorText(error, '保存邮件失败'))
  } finally {
    submitting.value = false
  }
}

async function send(row: AdminMailItem): Promise<void> {
  try {
    await ElMessageBox.confirm(
      row.audience.type === 'all'
        ? '将向全服玩家投递该邮件，确认发送？'
        : `将向玩家 #${row.audience.userId} 投递该邮件，确认发送？`,
      '发送邮件',
      { type: 'warning', confirmButtonText: '确认发送', cancelButtonText: '取消' },
    )
  } catch {
    return
  }
  try {
    const detail = await mailApi.send(row.id)
    ElMessage.success(`已发送（投递 ${detail.deliveryCount} 人）`)
    await load()
  } catch (error) {
    ElMessage.error(errorText(error, '发送失败'))
  }
}

async function cancel(row: AdminMailItem): Promise<void> {
  try {
    await ElMessageBox.confirm('确认取消该邮件？取消后不可发送。', '取消邮件', {
      type: 'warning',
      confirmButtonText: '确认取消',
      cancelButtonText: '返回',
    })
  } catch {
    return
  }
  try {
    await mailApi.cancel(row.id)
    ElMessage.success('邮件已取消')
    await load()
  } catch (error) {
    ElMessage.error(errorText(error, '取消失败'))
  }
}

onMounted(() => {
  void load()
})
</script>

<style scoped>
.user-id {
  margin-left: 12px;
}

.reward-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
</style>
