<template>
  <div>
    <PageHeader
      title="敏感词"
      description="启用中的敏感词会立即拦截新的收词申请（包含匹配）；已提交的申请不回扫。"
    >
      <template #actions>
        <el-button
          v-if="auth.hasPermission('sensitive_word.refresh')"
          type="warning"
          plain
          :loading="refreshing"
          @click="refreshCache"
        >
          重建索引
        </el-button>
        <el-button
          v-if="canWrite"
          type="primary"
          @click="openCreate"
        >
          新增敏感词
        </el-button>
        <el-button :loading="loading" @click="load">刷新</el-button>
      </template>
    </PageHeader>

    <div class="page-card">
      <div class="filter-bar">
        <el-input
          v-model="keyword"
          placeholder="搜索敏感词"
          clearable
          style="width: 200px"
          @keyup.enter="handleSearch"
          @clear="handleSearch"
        />
        <el-select
          v-model="enabled"
          placeholder="启用状态"
          clearable
          style="width: 140px"
          @change="handleSearch"
        >
          <el-option label="启用" :value="true" />
          <el-option label="停用" :value="false" />
        </el-select>
        <el-button type="primary" @click="handleSearch">查询</el-button>
        <el-button @click="resetFilters">重置</el-button>
      </div>

      <el-table v-loading="loading" :data="rows" size="small" empty-text="暂无敏感词">
        <el-table-column prop="word" label="敏感词" width="150">
          <template #default="{ row }">
            <span class="word-cell">{{ row.word }}</span>
          </template>
        </el-table-column>
        <el-table-column label="分类" width="100">
          <template #default="{ row }">
            <el-tag size="small" effect="plain">{{ categoryLabel(row.category) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="启用" width="90" align="center">
          <template #default="{ row }">
            <el-switch
              :model-value="row.enabled"
              :disabled="!canWrite || togglingId === row.id"
              @change="(value: string | number | boolean) => toggleEnabled(row, value)"
            />
          </template>
        </el-table-column>
        <el-table-column label="备注" min-width="180">
          <template #default="{ row }">
            <span>{{ row.note || '-' }}</span>
          </template>
        </el-table-column>
        <el-table-column label="创建时间" width="160">
          <template #default="{ row }">{{ formatDateTime(row.createdAt) }}</template>
        </el-table-column>
        <el-table-column label="更新时间" width="160">
          <template #default="{ row }">{{ formatDateTime(row.updatedAt) }}</template>
        </el-table-column>
        <el-table-column v-if="canWrite" label="操作" width="130" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openEdit(row)">编辑</el-button>
            <el-button link type="danger" @click="remove(row)">删除</el-button>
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

    <el-dialog
      v-model="dialogVisible"
      :title="editing ? '编辑敏感词' : '新增敏感词'"
      width="460px"
    >
      <el-form ref="formRef" :model="form" :rules="rules" label-width="80px">
        <el-form-item label="敏感词" prop="word">
          <el-input
            v-model="form.word"
            :disabled="editing !== null"
            maxlength="32"
            show-word-limit
            placeholder="1-32 字，不能为空"
          />
        </el-form-item>
        <el-form-item label="分类" prop="category">
          <el-select v-model="form.category" style="width: 100%">
            <el-option
              v-for="(label, value) in CATEGORY_LABELS"
              :key="value"
              :label="label"
              :value="value"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="备注" prop="note">
          <el-input
            v-model="form.note"
            type="textarea"
            :rows="3"
            maxlength="255"
            show-word-limit
            placeholder="可选"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="submitting" @click="submit">
          {{ editing ? '保存' : '创建' }}
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import {
  ElMessage,
  ElMessageBox,
  type FormInstance,
  type FormRules,
} from 'element-plus'
import PageHeader from '@/components/PageHeader.vue'
import { sensitiveWordApi } from '@/api/admin'
import { ApiError } from '@/api/client'
import { useAuthStore } from '@/stores/auth'
import { CATEGORY_LABELS, formatDateTime } from '@/utils/format'
import type { SensitiveWordItem } from '@/types/api'

const auth = useAuthStore()
const canWrite = computed(() => auth.hasPermission('sensitive_word.write'))

const keyword = ref('')
const enabled = ref<boolean | null>(null)
const page = ref(1)
const pageSize = ref(20)
const total = ref(0)
const rows = ref<SensitiveWordItem[]>([])
const loading = ref(false)
const refreshing = ref(false)
const togglingId = ref<number | null>(null)

const dialogVisible = ref(false)
const submitting = ref(false)
const editing = ref<SensitiveWordItem | null>(null)
const formRef = ref<FormInstance>()
const form = reactive({
  word: '',
  category: 'ad',
  note: '',
})

const rules: FormRules = {
  word: [
    { required: true, message: '请输入敏感词', trigger: 'blur' },
    { max: 32, message: '敏感词最多 32 字', trigger: 'blur' },
  ],
  category: [{ required: true, message: '请选择分类', trigger: 'change' }],
}

function categoryLabel(value: string): string {
  return CATEGORY_LABELS[value] ?? value
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback
}

async function load(): Promise<void> {
  loading.value = true
  try {
    const result = await sensitiveWordApi.list({
      q: keyword.value.trim() || undefined,
      enabled: enabled.value === null ? undefined : enabled.value,
      page: page.value,
      pageSize: pageSize.value,
    })
    rows.value = result.list
    total.value = result.total
  } catch (error) {
    ElMessage.error(errorText(error, '敏感词加载失败'))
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
  keyword.value = ''
  enabled.value = null
  page.value = 1
  void load()
}

function openCreate(): void {
  editing.value = null
  form.word = ''
  form.category = 'ad'
  form.note = ''
  dialogVisible.value = true
}

function openEdit(row: SensitiveWordItem): void {
  editing.value = row
  form.word = row.word
  form.category = row.category
  form.note = row.note ?? ''
  dialogVisible.value = true
}

async function submit(): Promise<void> {
  const instance = formRef.value
  if (!instance) return
  try {
    await instance.validate()
  } catch {
    return
  }
  submitting.value = true
  try {
    if (editing.value) {
      await sensitiveWordApi.update(editing.value.id, {
        category: form.category,
        note: form.note,
      })
      ElMessage.success('敏感词已更新')
    } else {
      await sensitiveWordApi.create({
        word: form.word,
        category: form.category,
        note: form.note,
      })
      ElMessage.success('敏感词已创建，新申请立即生效')
    }
    dialogVisible.value = false
    await load()
  } catch (error) {
    ElMessage.error(errorText(error, '保存敏感词失败'))
  } finally {
    submitting.value = false
  }
}

async function toggleEnabled(row: SensitiveWordItem, value: unknown): Promise<void> {
  const next = value === true
  togglingId.value = row.id
  try {
    await sensitiveWordApi.update(row.id, { enabled: next })
    row.enabled = next
    ElMessage.success(next ? '已启用' : '已停用')
  } catch (error) {
    ElMessage.error(errorText(error, '切换启用状态失败'))
  } finally {
    togglingId.value = null
  }
}

async function remove(row: SensitiveWordItem): Promise<void> {
  try {
    await ElMessageBox.confirm(
      `确认删除敏感词「${row.word}」？历史审计记录会保留。`,
      '删除敏感词',
      { type: 'warning', confirmButtonText: '确认删除', cancelButtonText: '取消' },
    )
  } catch {
    return
  }
  try {
    await sensitiveWordApi.remove(row.id)
    ElMessage.success('已删除')
    if (rows.value.length === 1 && page.value > 1) page.value -= 1
    await load()
  } catch (error) {
    ElMessage.error(errorText(error, '删除敏感词失败'))
  }
}

async function refreshCache(): Promise<void> {
  refreshing.value = true
  try {
    const result = await sensitiveWordApi.refresh()
    ElMessage.success(`敏感词索引已重建，启用中 ${result.words} 条`)
  } catch (error) {
    ElMessage.error(errorText(error, '重建敏感词索引失败'))
  } finally {
    refreshing.value = false
  }
}

onMounted(() => {
  void load()
})
</script>
