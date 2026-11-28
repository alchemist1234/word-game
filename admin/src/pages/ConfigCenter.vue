<template>
  <div>
    <PageHeader
      title="配置中心"
      description="版本化配置：草稿 → 校验 → 发布；发布后立即对运行时生效，未发布时使用文件默认值。"
    >
      <template #actions>
        <el-button :loading="loading" @click="reload">刷新</el-button>
      </template>
    </PageHeader>

    <div class="page-card">
      <el-tabs v-model="activeNamespace" @tab-change="handleNamespaceChange">
        <el-tab-pane
          v-for="item in namespaces"
          :key="item.namespace"
          :name="item.namespace"
        >
          <template #label>
            {{ item.name }}
            <el-tag
              v-if="item.publishedVersion"
              size="small"
              type="success"
              effect="plain"
              class="tab-tag"
            >
              v{{ item.publishedVersion }}
            </el-tag>
            <el-tag v-else size="small" type="info" effect="plain" class="tab-tag">
              未发布
            </el-tag>
          </template>
        </el-tab-pane>
      </el-tabs>

      <el-alert v-if="activeSummary" type="info" :closable="false" show-icon class="ns-info">
        <template #title>
          {{ activeSummary.description }} ·
          <template v-if="activeSummary.publishedVersion">
            当前生效 v{{ activeSummary.publishedVersion }}
            （发布于 {{ formatDateTime(activeSummary.publishedAt) }}）
          </template>
          <template v-else>尚未发布，运行时使用代码内文件默认值</template>
          <template v-if="activeSummary.draftVersion">
            · 存在草稿 v{{ activeSummary.draftVersion }}
          </template>
        </template>
      </el-alert>

      <div class="filter-bar">
        <el-button
          v-if="canEdit"
          type="primary"
          :disabled="!activeNamespace"
          :loading="creating"
          @click="createDraft"
        >
          新建草稿
        </el-button>
        <span class="muted">
          草稿基于当前生效版本（或文件默认值）；发布前必须通过命名空间校验。
        </span>
      </div>

      <el-table
        v-loading="loading"
        :data="versions"
        size="small"
        empty-text="暂无版本，点击「新建草稿」开始"
      >
        <el-table-column label="版本" width="80">
          <template #default="{ row }">v{{ row.version }}</template>
        </el-table-column>
        <el-table-column label="状态" width="100">
          <template #default="{ row }">
            <el-tag size="small" :type="statusTag(row.status)">
              {{ statusLabel(row.status) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="创建" min-width="140">
          <template #default="{ row }">
            {{ row.createdByName || '-' }}
            <div class="muted small">{{ formatDateTime(row.createdAt) }}</div>
          </template>
        </el-table-column>
        <el-table-column label="发布" min-width="140">
          <template #default="{ row }">
            <template v-if="row.publishedAt">
              {{ row.publishedByName || '-' }}
              <div class="muted small">{{ formatDateTime(row.publishedAt) }}</div>
            </template>
            <span v-else class="muted">-</span>
          </template>
        </el-table-column>
        <el-table-column label="回滚自" width="90">
          <template #default="{ row }">
            {{ row.rollbackFrom ? `v${row.rollbackFrom}` : '-' }}
          </template>
        </el-table-column>
        <el-table-column label="大小" width="90" align="right">
          <template #default="{ row }">{{ formatBytes(row.payloadSize) }}</template>
        </el-table-column>
        <el-table-column label="备注" min-width="140">
          <template #default="{ row }">{{ row.note || '-' }}</template>
        </el-table-column>
        <el-table-column label="操作" width="260" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openView(row)">查看</el-button>
            <template v-if="row.status === 'draft'">
              <el-button v-if="canEdit" link type="primary" @click="openEdit(row)">
                编辑
              </el-button>
              <el-button
                v-if="canPublish"
                link
                type="success"
                @click="publishVersion(row)"
              >
                发布
              </el-button>
              <el-button v-if="canEdit" link type="danger" @click="archiveDraft(row)">
                丢弃
              </el-button>
            </template>
            <el-button
              v-else-if="row.status === 'archived' && row.publishedAt && canRollback"
              link
              type="warning"
              @click="rollbackVersion(row)"
            >
              回滚到此版本
            </el-button>
          </template>
        </el-table-column>
      </el-table>
    </div>

    <!-- 编辑草稿 -->
    <el-dialog
      v-model="editorVisible"
      :title="`编辑草稿 · ${activeNamespace} v${editingVersion ?? ''}`"
      width="760px"
      :close-on-click-modal="false"
    >
      <el-form label-position="top">
        <el-form-item label="配置 JSON">
          <el-input
            v-model="editorText"
            type="textarea"
            :autosize="{ minRows: 16, maxRows: 28 }"
            class="json-input"
            spellcheck="false"
          />
        </el-form-item>
        <el-form-item label="备注（可选）">
          <el-input v-model="editorNote" maxlength="255" show-word-limit />
        </el-form-item>
      </el-form>

      <el-alert
        v-if="validationErrors.length > 0"
        type="error"
        :closable="false"
        show-icon
        title="校验未通过"
      >
        <ul class="error-list">
          <li v-for="(error, index) in validationErrors" :key="index">{{ error }}</li>
        </ul>
      </el-alert>
      <el-alert
        v-else-if="validatedOk"
        type="success"
        :closable="false"
        show-icon
        title="校验通过"
      />

      <template #footer>
        <el-button @click="editorVisible = false">取消</el-button>
        <el-button :loading="saving" @click="saveDraft">保存草稿</el-button>
        <el-button :loading="validating" @click="saveAndValidate">保存并校验</el-button>
        <el-button
          v-if="canPublish"
          type="primary"
          :loading="publishing"
          @click="saveAndPublish"
        >
          保存并发布
        </el-button>
      </template>
    </el-dialog>

    <!-- 查看版本 -->
    <el-dialog v-model="viewVisible" title="版本内容（只读）" width="760px">
      <p v-if="viewing" class="muted small">
        {{ activeNamespace }} v{{ viewing.version }} · {{ statusLabel(viewing.status) }} ·
        校验值 {{ viewing.checksum.slice(0, 12) }}…
      </p>
      <JsonViewer :value="viewing?.payload" />
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import PageHeader from '@/components/PageHeader.vue'
import JsonViewer from '@/components/JsonViewer.vue'
import { configApi } from '@/api/admin'
import { ApiError } from '@/api/client'
import { useAuthStore } from '@/stores/auth'
import { formatDateTime, type TagType } from '@/utils/format'
import type {
  ConfigNamespace,
  ConfigNamespaceSummary,
  ConfigVersionDetail,
  ConfigVersionItem,
} from '@/types/api'

const auth = useAuthStore()
const canEdit = computed(() => auth.hasPermission('config.edit'))
const canPublish = computed(() => auth.hasPermission('config.publish'))
const canRollback = computed(() => auth.hasPermission('config.rollback'))

const namespaces = ref<ConfigNamespaceSummary[]>([])
const activeNamespace = ref<ConfigNamespace | ''>('')
const versions = ref<ConfigVersionItem[]>([])
const loading = ref(false)
const creating = ref(false)

const editorVisible = ref(false)
const editingVersion = ref<number | null>(null)
const editorText = ref('')
const editorNote = ref('')
const saving = ref(false)
const validating = ref(false)
const publishing = ref(false)
const validationErrors = ref<string[]>([])
const validatedOk = ref(false)

const viewVisible = ref(false)
const viewing = ref<ConfigVersionDetail | null>(null)

// 内容变更后旧校验结果立即失效，避免「已改动但仍显示校验通过」
watch(editorText, () => {
  validationErrors.value = []
  validatedOk.value = false
})

const activeSummary = computed(() =>
  namespaces.value.find((item) => item.namespace === activeNamespace.value),
)

function statusLabel(status: string): string {
  if (status === 'draft') return '草稿'
  if (status === 'published') return '已发布'
  return '已归档'
}

function statusTag(status: string): TagType {
  if (status === 'draft') return 'warning'
  if (status === 'published') return 'success'
  return 'info'
}

function formatBytes(size: number): string {
  if (!Number.isFinite(size) || size <= 0) return '-'
  if (size < 1024) return `${size} B`
  return `${(size / 1024).toFixed(1)} KB`
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback
}

async function loadNamespaces(): Promise<void> {
  namespaces.value = await configApi.listNamespaces()
  if (!activeNamespace.value && namespaces.value.length > 0) {
    activeNamespace.value = namespaces.value[0].namespace
  }
}

async function loadVersions(): Promise<void> {
  if (!activeNamespace.value) return
  versions.value = await configApi.listVersions(activeNamespace.value)
}

async function reload(): Promise<void> {
  loading.value = true
  try {
    await loadNamespaces()
    await loadVersions()
  } catch (error) {
    ElMessage.error(errorText(error, '配置加载失败'))
  } finally {
    loading.value = false
  }
}

async function handleNamespaceChange(): Promise<void> {
  const ns = activeNamespace.value
  if (!ns) return
  // 先清空，避免切换失败时仍展示上一个命名空间的版本
  versions.value = []
  loading.value = true
  try {
    const result = await configApi.listVersions(ns)
    // 快速连续切换时丢弃过期响应
    if (ns === activeNamespace.value) versions.value = result
  } catch (error) {
    if (ns === activeNamespace.value) {
      ElMessage.error(errorText(error, '配置版本加载失败'))
    }
  } finally {
    if (ns === activeNamespace.value) loading.value = false
  }
}

function prettyPayload(payload: unknown): string {
  return JSON.stringify(payload, null, 2)
}

async function createDraft(): Promise<void> {
  const ns = activeNamespace.value
  if (!ns) return
  creating.value = true
  let draft: ConfigVersionItem
  try {
    draft = await configApi.createDraft(ns)
  } catch (error) {
    ElMessage.error(errorText(error, '创建草稿失败'))
    return
  } finally {
    creating.value = false
  }
  ElMessage.success(`已创建草稿 v${draft.version}`)
  try {
    await loadNamespaces()
    await loadVersions()
    const detail = await configApi.getVersion(ns, draft.version)
    openEditor(detail)
  } catch {
    // 草稿已创建成功，后续刷新失败不应误报为创建失败
    ElMessage.warning(`草稿 v${draft.version} 已创建，但加载内容失败，请刷新后编辑`)
  }
}

function openEditor(detail: ConfigVersionDetail): void {
  editingVersion.value = detail.version
  editorText.value = prettyPayload(detail.payload)
  editorNote.value = detail.note ?? ''
  validationErrors.value = []
  validatedOk.value = false
  editorVisible.value = true
}

async function openEdit(row: ConfigVersionItem): Promise<void> {
  if (!activeNamespace.value) return
  try {
    const detail = await configApi.getVersion(activeNamespace.value, row.version)
    openEditor(detail)
  } catch (error) {
    ElMessage.error(errorText(error, '加载草稿失败'))
  }
}

async function openView(row: ConfigVersionItem): Promise<void> {
  if (!activeNamespace.value) return
  try {
    viewing.value = await configApi.getVersion(activeNamespace.value, row.version)
    viewVisible.value = true
  } catch (error) {
    ElMessage.error(errorText(error, '加载版本内容失败'))
  }
}

function parseEditorPayload(): unknown | null {
  try {
    return JSON.parse(editorText.value) as unknown
  } catch {
    ElMessage.error('JSON 格式不合法，请检查后再保存')
    return null
  }
}

async function saveDraftInternal(showMessage: boolean): Promise<boolean> {
  if (!activeNamespace.value || editingVersion.value === null) return false
  const payload = parseEditorPayload()
  if (payload === null) return false
  if (typeof payload !== 'object') {
    ElMessage.error('配置必须是 JSON 对象或数组')
    return false
  }
  saving.value = true
  try {
    await configApi.updateDraft(
      activeNamespace.value,
      editingVersion.value,
      payload,
      editorNote.value.trim() || undefined,
    )
    if (showMessage) ElMessage.success('草稿已保存')
    await loadVersions()
    return true
  } catch (error) {
    ElMessage.error(errorText(error, '保存草稿失败'))
    return false
  } finally {
    saving.value = false
  }
}

async function saveDraft(): Promise<void> {
  await saveDraftInternal(true)
}

async function saveAndValidate(): Promise<void> {
  if (!(await saveDraftInternal(false))) return
  if (!activeNamespace.value || editingVersion.value === null) return
  validating.value = true
  validationErrors.value = []
  validatedOk.value = false
  try {
    const result = await configApi.validate(activeNamespace.value, editingVersion.value)
    validationErrors.value = result.errors
    validatedOk.value = result.ok
    if (result.ok) ElMessage.success('校验通过')
  } catch (error) {
    ElMessage.error(errorText(error, '校验失败'))
  } finally {
    validating.value = false
  }
}

async function saveAndPublish(): Promise<void> {
  if (!(await saveDraftInternal(false))) return
  if (!activeNamespace.value || editingVersion.value === null) return
  try {
    await ElMessageBox.confirm(
      '发布后立即对运行时生效，并归档当前生效版本。确认发布？',
      '发布配置',
      { type: 'warning', confirmButtonText: '确认发布', cancelButtonText: '取消' },
    )
  } catch {
    return
  }
  publishing.value = true
  try {
    await configApi.publish(
      activeNamespace.value,
      editingVersion.value,
      editorNote.value.trim(),
    )
    ElMessage.success('配置已发布')
    editorVisible.value = false
    await reload()
  } catch (error) {
    const message = errorText(error, '发布失败')
    if (error instanceof ApiError && error.code === 'CONFIG_INVALID') {
      validationErrors.value = [message]
    }
    ElMessage.error(message)
  } finally {
    publishing.value = false
  }
}

async function publishVersion(row: ConfigVersionItem): Promise<void> {
  if (!activeNamespace.value) return
  try {
    await ElMessageBox.confirm(
      `确认发布 ${activeNamespace.value} v${row.version}？当前生效版本会被归档。`,
      '发布配置',
      { type: 'warning', confirmButtonText: '确认发布', cancelButtonText: '取消' },
    )
  } catch {
    return
  }
  try {
    await configApi.publish(activeNamespace.value, row.version)
    ElMessage.success('配置已发布')
    await reload()
  } catch (error) {
    ElMessage.error(errorText(error, '发布失败'))
  }
}

async function rollbackVersion(row: ConfigVersionItem): Promise<void> {
  if (!activeNamespace.value) return
  try {
    await ElMessageBox.confirm(
      `确认回滚到 ${activeNamespace.value} v${row.version}？当前生效版本会被归档。`,
      '回滚配置',
      { type: 'warning', confirmButtonText: '确认回滚', cancelButtonText: '取消' },
    )
  } catch {
    return
  }
  try {
    await configApi.rollback(activeNamespace.value, row.version)
    ElMessage.success(`已回滚到 v${row.version}`)
    await reload()
  } catch (error) {
    ElMessage.error(errorText(error, '回滚失败'))
  }
}

async function archiveDraft(row: ConfigVersionItem): Promise<void> {
  if (!activeNamespace.value) return
  try {
    await ElMessageBox.confirm(
      `确认丢弃草稿 v${row.version}？该版本会标记为已归档。`,
      '丢弃草稿',
      { type: 'warning', confirmButtonText: '确认丢弃', cancelButtonText: '取消' },
    )
  } catch {
    return
  }
  try {
    await configApi.archive(activeNamespace.value, row.version)
    ElMessage.success('草稿已丢弃')
    await reload()
  } catch (error) {
    ElMessage.error(errorText(error, '丢弃草稿失败'))
  }
}

onMounted(() => {
  void reload()
})
</script>

<style scoped>
.ns-info {
  margin-bottom: 12px;
}

.tab-tag {
  margin-left: 6px;
}

.small {
  font-size: 12px;
}

.json-input :deep(textarea) {
  font-family: 'JetBrains Mono', Consolas, Menlo, monospace;
  font-size: 12px;
  line-height: 1.6;
}

.error-list {
  margin: 6px 0 0;
  padding-left: 18px;
  max-height: 160px;
  overflow: auto;
}
</style>
