<template>
  <div>
    <PageHeader
      title="游戏内公告"
      description="按平台与时间窗展示；未设置平台表示全平台。发布后到生效时间自动对玩家可见。"
    >
      <template #actions>
        <el-button v-if="canManage" type="primary" @click="openCreate">新建公告</el-button>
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
            v-for="(label, value) in ANNOUNCEMENT_STATUS_LABELS"
            :key="value"
            :label="label"
            :value="value"
          />
        </el-select>
        <el-button type="primary" @click="handleSearch">查询</el-button>
      </div>

      <el-table v-loading="loading" :data="rows" size="small" empty-text="暂无公告">
        <el-table-column prop="id" label="ID" width="70" />
        <el-table-column prop="title" label="标题" min-width="180" />
        <el-table-column label="平台" width="180">
          <template #default="{ row }">
            {{ row.platforms.length > 0 ? row.platforms.join('、') : '全平台' }}
          </template>
        </el-table-column>
        <el-table-column label="状态" width="90">
          <template #default="{ row }">
            <el-tag size="small" :type="statusTag(row.status)">
              {{ labelOf(ANNOUNCEMENT_STATUS_LABELS, row.status) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="开始" width="160">
          <template #default="{ row }">{{ formatDateTime(row.startAt) }}</template>
        </el-table-column>
        <el-table-column label="结束" width="160">
          <template #default="{ row }">{{ formatDateTime(row.endAt) }}</template>
        </el-table-column>
        <el-table-column label="创建人" width="100">
          <template #default="{ row }">{{ row.createdByName || '-' }}</template>
        </el-table-column>
        <el-table-column v-if="canManage" label="操作" width="180" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openView(row)">查看</el-button>
            <template v-if="row.status === 'draft'">
              <el-button link type="primary" @click="openEdit(row)">编辑</el-button>
              <el-button link type="success" @click="publish(row)">发布</el-button>
            </template>
            <el-button
              v-if="row.status !== 'archived'"
              link
              type="danger"
              @click="archive(row)"
            >
              归档
            </el-button>
          </template>
        </el-table-column>
        <el-table-column v-else label="操作" width="80" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openView(row)">查看</el-button>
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
      :title="readonly ? '公告详情' : editingId ? '编辑公告' : '新建公告'"
      width="620px"
      :close-on-click-modal="false"
    >
      <el-form label-position="top" :disabled="readonly">
        <el-form-item label="标题">
          <el-input v-model="form.title" maxlength="128" show-word-limit />
        </el-form-item>
        <el-form-item label="正文">
          <el-input v-model="form.body" type="textarea" :rows="5" maxlength="5000" show-word-limit />
        </el-form-item>
        <el-form-item label="平台（不选为全平台）">
          <el-select v-model="form.platforms" multiple style="width: 100%">
            <el-option v-for="platform in PLATFORMS" :key="platform.value" :label="platform.label" :value="platform.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="开始时间">
          <el-date-picker
            v-model="form.startAt"
            type="datetime"
            value-format="YYYY-MM-DDTHH:mm:ss"
            placeholder="默认立即"
            style="width: 100%"
          />
        </el-form-item>
        <el-form-item label="结束时间（可选）">
          <el-date-picker
            v-model="form.endAt"
            type="datetime"
            value-format="YYYY-MM-DDTHH:mm:ss"
            placeholder="不填则长期有效"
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
import { computed, onMounted, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import PageHeader from '@/components/PageHeader.vue'
import { announcementApi } from '@/api/admin'
import { ApiError } from '@/api/client'
import { useAuthStore } from '@/stores/auth'
import {
  ANNOUNCEMENT_STATUS_LABELS,
  ANNOUNCEMENT_STATUS_TAGS,
  formatDateTime,
  type TagType,
} from '@/utils/format'
import type { AdminAnnouncementItem } from '@/types/api'

const PLATFORMS = [
  { label: 'H5', value: 'h5' },
  { label: '微信小程序', value: 'wechat_mp' },
  { label: '支付宝小程序', value: 'alipay_mp' },
  { label: '抖音小程序', value: 'douyin_mp' },
  { label: 'QQ 小程序', value: 'qq_mp' },
  { label: '百度小程序', value: 'baidu_mp' },
  { label: '快手小程序', value: 'kuaishou_mp' },
  { label: '快应用', value: 'quickapp' },
  { label: 'Android', value: 'android' },
  { label: 'iOS', value: 'ios' },
]

const auth = useAuthStore()
const canManage = computed(() => auth.hasPermission('announcement.manage'))

const rows = ref<AdminAnnouncementItem[]>([])
const total = ref(0)
const page = ref(1)
const pageSize = ref(20)
const status = ref('')
const loading = ref(false)

const dialogVisible = ref(false)
const readonly = ref(false)
const editingId = ref<number | null>(null)
const submitting = ref(false)
const form = reactive({
  title: '',
  body: '',
  platforms: [] as string[],
  startAt: '',
  endAt: '',
})

function labelOf(labels: Record<string, string>, value: string): string {
  return labels[value] ?? value
}

function statusTag(value: string): TagType {
  return ANNOUNCEMENT_STATUS_TAGS[value] ?? 'info'
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback
}

async function load(): Promise<void> {
  loading.value = true
  try {
    const result = await announcementApi.list({
      status: status.value || undefined,
      page: page.value,
      pageSize: pageSize.value,
    })
    rows.value = result.list
    total.value = result.total
  } catch (error) {
    ElMessage.error(errorText(error, '公告列表加载失败'))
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

function fillForm(item: AdminAnnouncementItem): void {
  form.title = item.title
  form.body = item.body
  form.platforms = [...item.platforms]
  form.startAt = item.startAt
  form.endAt = item.endAt ?? ''
}

function openCreate(): void {
  editingId.value = null
  readonly.value = false
  form.title = ''
  form.body = ''
  form.platforms = []
  form.startAt = ''
  form.endAt = ''
  dialogVisible.value = true
}

function openEdit(row: AdminAnnouncementItem): void {
  editingId.value = row.id
  readonly.value = false
  fillForm(row)
  dialogVisible.value = true
}

function openView(row: AdminAnnouncementItem): void {
  editingId.value = row.id
  readonly.value = true
  fillForm(row)
  dialogVisible.value = true
}

function buildPayload(): Record<string, unknown> {
  return {
    title: form.title.trim(),
    body: form.body.trim(),
    platforms: form.platforms,
    startAt: form.startAt || undefined,
    endAt: form.endAt || undefined,
  }
}

async function submit(): Promise<void> {
  if (form.title.trim().length === 0 || form.body.trim().length === 0) {
    ElMessage.warning('标题和正文不能为空')
    return
  }
  submitting.value = true
  try {
    if (editingId.value) {
      await announcementApi.update(editingId.value, buildPayload())
      ElMessage.success('公告已更新')
    } else {
      await announcementApi.create(buildPayload() as { title: string; body: string })
      ElMessage.success('公告草稿已创建')
    }
    dialogVisible.value = false
    await load()
  } catch (error) {
    ElMessage.error(errorText(error, '保存公告失败'))
  } finally {
    submitting.value = false
  }
}

async function publish(row: AdminAnnouncementItem): Promise<void> {
  try {
    await ElMessageBox.confirm(
      '发布后按平台与时间窗对玩家展示，确认发布？',
      '发布公告',
      { type: 'warning', confirmButtonText: '确认发布', cancelButtonText: '取消' },
    )
  } catch {
    return
  }
  try {
    await announcementApi.publish(row.id)
    ElMessage.success('公告已发布')
    await load()
  } catch (error) {
    ElMessage.error(errorText(error, '发布失败'))
  }
}

async function archive(row: AdminAnnouncementItem): Promise<void> {
  try {
    await ElMessageBox.confirm('归档后玩家将不再看到该公告，确认归档？', '归档公告', {
      type: 'warning',
      confirmButtonText: '确认归档',
      cancelButtonText: '取消',
    })
  } catch {
    return
  }
  try {
    await announcementApi.archive(row.id)
    ElMessage.success('公告已归档')
    await load()
  } catch (error) {
    ElMessage.error(errorText(error, '归档失败'))
  }
}

onMounted(() => {
  void load()
})
</script>
