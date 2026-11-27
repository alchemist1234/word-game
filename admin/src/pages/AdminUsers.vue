<template>
  <div>
    <PageHeader
      title="管理员账号"
      description="仅超级管理员可操作；不允许禁用或降级最后一个启用中的超级管理员。"
    >
      <template #actions>
        <el-button type="primary" @click="openCreate">新增管理员</el-button>
        <el-button :loading="loading" @click="load">刷新</el-button>
      </template>
    </PageHeader>

    <div class="page-card">
      <div class="filter-bar">
        <el-input
          v-model="keyword"
          placeholder="搜索登录名/显示名"
          clearable
          style="width: 220px"
          @keyup.enter="handleSearch"
          @clear="handleSearch"
        />
        <el-select
          v-model="role"
          placeholder="角色"
          clearable
          style="width: 150px"
          @change="handleSearch"
        >
          <el-option
            v-for="(label, value) in ROLE_LABELS"
            :key="value"
            :label="label"
            :value="value"
          />
        </el-select>
        <el-select
          v-model="status"
          placeholder="状态"
          clearable
          style="width: 130px"
          @change="handleSearch"
        >
          <el-option label="启用" value="active" />
          <el-option label="禁用" value="disabled" />
        </el-select>
        <el-button type="primary" @click="handleSearch">查询</el-button>
        <el-button @click="resetFilters">重置</el-button>
      </div>

      <el-table v-loading="loading" :data="rows" size="small" empty-text="暂无管理员">
        <el-table-column prop="username" label="登录名" width="140" />
        <el-table-column prop="displayName" label="显示名" width="140" />
        <el-table-column label="角色" width="120">
          <template #default="{ row }">
            <el-tag size="small" :type="roleTag(row.role)">{{ roleLabel(row.role) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="90">
          <template #default="{ row }">
            <el-tag size="small" :type="row.status === 'active' ? 'success' : 'info'">
              {{ row.status === 'active' ? '启用' : '禁用' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="最近登录" min-width="160">
          <template #default="{ row }">{{ formatDateTime(row.lastLoginAt) }}</template>
        </el-table-column>
        <el-table-column label="创建时间" min-width="160">
          <template #default="{ row }">{{ formatDateTime(row.createdAt) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="220" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="openEdit(row)">编辑</el-button>
            <el-button
              link
              type="warning"
              :disabled="isSelf(row)"
              :title="isSelf(row) ? '请使用右上角「修改密码」' : ''"
              @click="openResetPassword(row)"
            >
              重置密码
            </el-button>
            <el-button
              v-if="row.status === 'active'"
              link
              type="danger"
              :disabled="isSelf(row)"
              :title="isSelf(row) ? '不能禁用当前登录的管理员' : ''"
              @click="toggleStatus(row, false)"
            >
              禁用
            </el-button>
            <el-button v-else link type="success" @click="toggleStatus(row, true)">
              启用
            </el-button>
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

    <el-dialog v-model="createVisible" title="新增管理员" width="480px">
      <el-form ref="createFormRef" :model="createForm" :rules="createRules" label-width="90px">
        <el-form-item label="登录名" prop="username">
          <el-input v-model="createForm.username" maxlength="32" placeholder="3-32 位字母/数字/_.-" />
        </el-form-item>
        <el-form-item label="显示名" prop="displayName">
          <el-input v-model="createForm.displayName" maxlength="64" />
        </el-form-item>
        <el-form-item label="角色" prop="role">
          <el-select v-model="createForm.role" style="width: 100%">
            <el-option
              v-for="(label, value) in ROLE_LABELS"
              :key="value"
              :label="label"
              :value="value"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="初始密码" prop="password">
          <el-input
            v-model="createForm.password"
            type="password"
            show-password
            placeholder="10-64 位，含字母和数字"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="createVisible = false">取消</el-button>
        <el-button type="primary" :loading="submitting" @click="submitCreate">创建</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="editVisible" title="编辑管理员" width="440px">
      <el-form ref="editFormRef" :model="editForm" :rules="editRules" label-width="90px">
        <el-form-item label="登录名">
          <el-input :model-value="editing?.username ?? ''" disabled />
        </el-form-item>
        <el-form-item label="显示名" prop="displayName">
          <el-input v-model="editForm.displayName" maxlength="64" />
        </el-form-item>
        <el-form-item label="角色" prop="role">
          <el-select
            v-model="editForm.role"
            style="width: 100%"
            :disabled="editing !== null && isSelf(editing)"
          >
            <el-option
              v-for="(label, value) in ROLE_LABELS"
              :key="value"
              :label="label"
              :value="value"
            />
          </el-select>
          <span v-if="editing && isSelf(editing)" class="muted self-hint">
            不能修改自己的角色，请由其他超级管理员操作
          </span>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="editVisible = false">取消</el-button>
        <el-button type="primary" :loading="submitting" @click="submitEdit">保存</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="resetVisible" title="重置密码" width="440px">
      <el-form ref="resetFormRef" :model="resetForm" :rules="resetRules" label-width="90px">
        <el-form-item label="管理员">
          <el-input :model-value="editing?.username ?? ''" disabled />
        </el-form-item>
        <el-form-item label="新密码" prop="newPassword">
          <el-input
            v-model="resetForm.newPassword"
            type="password"
            show-password
            placeholder="10-64 位，含字母和数字"
          />
        </el-form-item>
      </el-form>
      <el-alert
        type="warning"
        :closable="false"
        show-icon
        title="重置后该管理员的旧登录状态立即失效"
      />
      <template #footer>
        <el-button @click="resetVisible = false">取消</el-button>
        <el-button type="primary" :loading="submitting" @click="submitReset">确认重置</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import {
  ElMessage,
  ElMessageBox,
  type FormInstance,
  type FormRules,
} from 'element-plus'
import PageHeader from '@/components/PageHeader.vue'
import { adminUserApi } from '@/api/admin'
import { ApiError } from '@/api/client'
import { useAuthStore } from '@/stores/auth'
import { ROLE_LABELS, ROLE_TAGS, formatDateTime, type TagType } from '@/utils/format'
import type { AdminUserItem } from '@/types/api'

const auth = useAuthStore()

const PASSWORD_RULE = /^(?=.*[A-Za-z])(?=.*\d)[\s\S]{10,64}$/
const PASSWORD_MESSAGE = '密码需 10-64 位且同时包含字母和数字'

const keyword = ref('')
const role = ref('')
const status = ref('')
const page = ref(1)
const pageSize = ref(20)
const total = ref(0)
const rows = ref<AdminUserItem[]>([])
const loading = ref(false)
const submitting = ref(false)

const createVisible = ref(false)
const editVisible = ref(false)
const resetVisible = ref(false)
const editing = ref<AdminUserItem | null>(null)

const createFormRef = ref<FormInstance>()
const createForm = reactive({
  username: '',
  displayName: '',
  role: 'reviewer',
  password: '',
})
const createRules: FormRules = {
  username: [
    { required: true, message: '请输入登录名', trigger: 'blur' },
    {
      pattern: /^[A-Za-z0-9_.-]{3,32}$/,
      message: '3-32 位，仅限字母、数字、下划线、点和横线',
      trigger: 'blur',
    },
  ],
  displayName: [{ required: true, message: '请输入显示名', trigger: 'blur' }],
  role: [{ required: true, message: '请选择角色', trigger: 'change' }],
  password: [
    { required: true, message: '请输入初始密码', trigger: 'blur' },
    { pattern: PASSWORD_RULE, message: PASSWORD_MESSAGE, trigger: 'blur' },
  ],
}

const editFormRef = ref<FormInstance>()
const editForm = reactive({
  displayName: '',
  role: 'reviewer',
})
const editRules: FormRules = {
  displayName: [{ required: true, message: '请输入显示名', trigger: 'blur' }],
  role: [{ required: true, message: '请选择角色', trigger: 'change' }],
}

const resetFormRef = ref<FormInstance>()
const resetForm = reactive({ newPassword: '' })
const resetRules: FormRules = {
  newPassword: [
    { required: true, message: '请输入新密码', trigger: 'blur' },
    { pattern: PASSWORD_RULE, message: PASSWORD_MESSAGE, trigger: 'blur' },
  ],
}

function isSelf(row: AdminUserItem): boolean {
  return row.id === auth.admin?.id
}

function roleLabel(value: string): string {
  return ROLE_LABELS[value] ?? value
}

function roleTag(value: string): TagType {
  return ROLE_TAGS[value] ?? 'info'
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback
}

async function load(): Promise<void> {
  loading.value = true
  try {
    const result = await adminUserApi.list({
      q: keyword.value.trim() || undefined,
      role: role.value || undefined,
      status: status.value || undefined,
      page: page.value,
      pageSize: pageSize.value,
    })
    rows.value = result.list
    total.value = result.total
  } catch (error) {
    ElMessage.error(errorText(error, '管理员列表加载失败'))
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
  role.value = ''
  status.value = ''
  page.value = 1
  void load()
}

function openCreate(): void {
  createForm.username = ''
  createForm.displayName = ''
  createForm.role = 'reviewer'
  createForm.password = ''
  createVisible.value = true
}

function openEdit(row: AdminUserItem): void {
  editing.value = row
  editForm.displayName = row.displayName
  editForm.role = row.role
  editVisible.value = true
}

function openResetPassword(row: AdminUserItem): void {
  editing.value = row
  resetForm.newPassword = ''
  resetVisible.value = true
}

async function submitCreate(): Promise<void> {
  const instance = createFormRef.value
  if (!instance) return
  try {
    await instance.validate()
  } catch {
    return
  }
  submitting.value = true
  try {
    await adminUserApi.create({
      username: createForm.username.trim(),
      displayName: createForm.displayName.trim(),
      role: createForm.role,
      password: createForm.password,
    })
    ElMessage.success('管理员已创建')
    createVisible.value = false
    await load()
  } catch (error) {
    ElMessage.error(errorText(error, '创建管理员失败'))
  } finally {
    submitting.value = false
  }
}

async function submitEdit(): Promise<void> {
  const instance = editFormRef.value
  const target = editing.value
  if (!instance || !target) return
  try {
    await instance.validate()
  } catch {
    return
  }
  submitting.value = true
  try {
    await adminUserApi.update(target.id, {
      displayName: editForm.displayName.trim(),
      role: editForm.role,
    })
    ElMessage.success('已保存')
    editVisible.value = false
    await load()
  } catch (error) {
    ElMessage.error(errorText(error, '保存管理员失败'))
  } finally {
    submitting.value = false
  }
}

async function toggleStatus(row: AdminUserItem, enable: boolean): Promise<void> {
  try {
    await ElMessageBox.confirm(
      enable
        ? `确认启用「${row.username}」？`
        : `确认禁用「${row.username}」？其已登录会话会立即失效。`,
      enable ? '启用管理员' : '禁用管理员',
      { type: 'warning', confirmButtonText: '确认', cancelButtonText: '取消' },
    )
  } catch {
    return
  }
  try {
    if (enable) await adminUserApi.enable(row.id)
    else await adminUserApi.disable(row.id)
    ElMessage.success(enable ? '已启用' : '已禁用')
    await load()
  } catch (error) {
    ElMessage.error(errorText(error, enable ? '启用失败' : '禁用失败'))
  }
}

async function submitReset(): Promise<void> {
  const instance = resetFormRef.value
  const target = editing.value
  if (!instance || !target) return
  try {
    await instance.validate()
  } catch {
    return
  }
  submitting.value = true
  try {
    await adminUserApi.resetPassword(target.id, resetForm.newPassword)
    ElMessage.success('密码已重置，旧登录状态已失效')
    resetVisible.value = false
  } catch (error) {
    ElMessage.error(errorText(error, '重置密码失败'))
  } finally {
    submitting.value = false
  }
}

onMounted(() => {
  void load()
})
</script>

<style scoped>
.self-hint {
  font-size: 12px;
  line-height: 1.6;
}
</style>
