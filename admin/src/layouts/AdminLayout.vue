<template>
  <el-container class="layout">
    <el-aside width="208px" class="sidebar">
      <div class="brand">
        <span class="brand-mark">字</span>
        <div class="brand-text">
          <strong>字海寻词</strong>
          <small>运营管理端</small>
        </div>
      </div>
      <el-menu
        :default-active="activeMenu"
        router
        background-color="#1f2d3d"
        text-color="#c0c8d3"
        active-text-color="#ffffff"
        class="menu"
      >
        <el-menu-item
          v-for="item in visibleMenus"
          :key="item.path"
          :index="item.path"
        >
          {{ item.label }}
        </el-menu-item>
      </el-menu>
    </el-aside>

    <el-container>
      <el-header class="topbar">
        <div class="page-title">{{ currentTitle }}</div>
        <div class="topbar-right">
          <el-tag size="small" effect="plain" type="info">
            {{ roleLabel }}
          </el-tag>
          <el-dropdown trigger="click" @command="handleCommand">
            <span class="admin-name" :title="admin ? `@${admin.username}` : ''">
              {{ admin?.displayName || admin?.username || '未登录' }}
              <span v-if="admin" class="admin-account">@{{ admin.username }}</span>
              <span class="caret">▾</span>
            </span>
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item command="password">修改密码</el-dropdown-item>
                <el-dropdown-item command="logout" divided>退出登录</el-dropdown-item>
              </el-dropdown-menu>
            </template>
          </el-dropdown>
        </div>
      </el-header>

      <el-main class="main">
        <el-alert
          v-if="mfaWarning"
          type="warning"
          :closable="false"
          show-icon
          class="mfa-banner"
        >
          <template #title>
            当前角色建议开启二次验证，
            <router-link to="/security">前往账号安全</router-link>
          </template>
        </el-alert>
        <router-view />
      </el-main>
    </el-container>
  </el-container>

  <el-dialog v-model="passwordVisible" title="修改密码" width="420px">
    <el-form
      ref="passwordFormRef"
      :model="passwordForm"
      :rules="passwordRules"
      label-width="88px"
    >
      <el-form-item label="原密码" prop="oldPassword">
        <el-input v-model="passwordForm.oldPassword" type="password" show-password />
      </el-form-item>
      <el-form-item label="新密码" prop="newPassword">
        <el-input v-model="passwordForm.newPassword" type="password" show-password />
      </el-form-item>
      <el-form-item label="确认密码" prop="confirmPassword">
        <el-input v-model="passwordForm.confirmPassword" type="password" show-password />
      </el-form-item>
      <el-alert
        type="info"
        :closable="false"
        show-icon
        title="密码需 10-64 位且同时包含字母和数字；修改后需要重新登录"
      />
    </el-form>
    <template #footer>
      <el-button @click="passwordVisible = false">取消</el-button>
      <el-button type="primary" :loading="passwordSubmitting" @click="submitPassword">
        确认修改
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox, type FormInstance, type FormRules } from 'element-plus'
import { useAuthStore } from '@/stores/auth'
import { authApi } from '@/api/admin'
import { ApiError } from '@/api/client'
import { ROLE_LABELS } from '@/utils/format'

interface MenuItem {
  label: string
  path: string
  permission?: string
}

const MENUS: MenuItem[] = [
  { label: '看板', path: '/dashboard', permission: 'dashboard.read' },
  { label: '收词审核', path: '/word-applies', permission: 'word_apply.read' },
  { label: '词库查询', path: '/dictionary', permission: 'dictionary.read' },
  { label: '敏感词', path: '/sensitive-words', permission: 'sensitive_word.read' },
  { label: '配置中心', path: '/configs', permission: 'config.read' },
  { label: '用户管理', path: '/users', permission: 'user.read' },
  { label: '经济审批', path: '/economy-approvals', permission: 'economy.read' },
  { label: '游戏内邮件', path: '/mail', permission: 'user.mail' },
  { label: '公告', path: '/announcements', permission: 'announcement.read' },
  { label: '举报处理', path: '/reports', permission: 'report.read' },
  { label: '客服工单', path: '/support-tickets', permission: 'ticket.read' },
  { label: '审计日志', path: '/audit-logs', permission: 'audit.read' },
  { label: '管理员', path: '/admins', permission: 'admin.manage' },
  { label: '账号安全', path: '/security' },
]

const auth = useAuthStore()
const route = useRoute()
const router = useRouter()

const admin = computed(() => auth.admin)
const roleLabel = computed(() => ROLE_LABELS[admin.value?.role ?? ''] ?? '未知角色')
const visibleMenus = computed(() =>
  MENUS.filter((item) => !item.permission || auth.hasPermission(item.permission)),
)
// 与后端 MFA_REQUIRED_ROLES 保持一致；权威判断以 mfaApi.status().required 为准
const MFA_REQUIRED_ROLES: readonly string[] = ['super_admin', 'economy_operator']
const mfaWarning = computed(() => {
  const admin = auth.admin
  if (!admin || admin.mfaEnabled) return false
  const roles = admin.roleCodes.length > 0 ? admin.roleCodes : [admin.role]
  return roles.some((role) => MFA_REQUIRED_ROLES.includes(role))
})
const currentTitle = computed(() =>
  typeof route.meta.title === 'string' ? route.meta.title : '运营管理端',
)
const activeMenu = computed(() =>
  route.path.startsWith('/word-applies') ? '/word-applies' : route.path,
)

const passwordVisible = ref(false)
const passwordSubmitting = ref(false)
const passwordFormRef = ref<FormInstance>()
const passwordForm = reactive({
  oldPassword: '',
  newPassword: '',
  confirmPassword: '',
})

const passwordRules: FormRules = {
  oldPassword: [{ required: true, message: '请输入原密码', trigger: 'blur' }],
  newPassword: [
    { required: true, message: '请输入新密码', trigger: 'blur' },
    {
      pattern: /^(?=.*[A-Za-z])(?=.*\d)[\s\S]{10,64}$/,
      message: '密码需 10-64 位且同时包含字母和数字',
      trigger: 'blur',
    },
  ],
  confirmPassword: [
    { required: true, message: '请再次输入新密码', trigger: 'blur' },
    {
      validator: (_rule, value: string, callback: (error?: Error) => void) => {
        if (value !== passwordForm.newPassword) {
          callback(new Error('两次输入的密码不一致'))
          return
        }
        callback()
      },
      trigger: 'blur',
    },
  ],
}

async function handleCommand(command: string): Promise<void> {
  if (command === 'password') {
    passwordForm.oldPassword = ''
    passwordForm.newPassword = ''
    passwordForm.confirmPassword = ''
    passwordVisible.value = true
    return
  }
  if (command === 'logout') {
    try {
      await ElMessageBox.confirm('确认退出登录？', '提示', { type: 'warning' })
    } catch {
      return
    }
    try {
      await authApi.logout()
    } catch {
      // 登出失败不阻塞本地清理
    }
    auth.logout()
    void router.replace({ name: 'login' })
  }
}

async function submitPassword(): Promise<void> {
  const form = passwordFormRef.value
  if (!form) return
  try {
    await form.validate()
  } catch {
    return
  }
  passwordSubmitting.value = true
  try {
    await authApi.changePassword(passwordForm.oldPassword, passwordForm.newPassword)
    ElMessage.success('密码已修改，请重新登录')
    passwordVisible.value = false
    auth.logout()
    void router.replace({ name: 'login' })
  } catch (error) {
    ElMessage.error(error instanceof ApiError ? error.message : '修改密码失败')
  } finally {
    passwordSubmitting.value = false
  }
}
</script>

<style scoped>
.layout {
  min-height: 100vh;
}

.sidebar {
  background: var(--admin-sidebar);
  display: flex;
  flex-direction: column;
}

.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 18px 16px;
  color: #fff;
}

.brand-mark {
  width: 34px;
  height: 34px;
  border-radius: 8px;
  background: var(--admin-sidebar-active);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-weight: 700;
  font-size: 18px;
}

.brand-text {
  display: flex;
  flex-direction: column;
  line-height: 1.2;
}

.brand-text small {
  color: #8fa3bb;
  font-size: 12px;
}

.menu {
  border-right: none;
  flex: 1;
}

.topbar {
  background: #fff;
  border-bottom: 1px solid #e4e7ed;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 24px;
  height: 56px;
}

.page-title {
  font-size: 16px;
  font-weight: 600;
}

.topbar-right {
  display: flex;
  align-items: center;
  gap: 12px;
}

.admin-name {
  cursor: pointer;
  color: #303133;
  outline: none;
}

.admin-account {
  color: var(--admin-text-muted);
  font-size: 12px;
  margin-left: 4px;
}

.caret {
  color: #909399;
  font-size: 12px;
  margin-left: 2px;
}

.main {
  padding: 20px 24px 32px;
  background: var(--admin-bg);
}

.mfa-banner {
  margin-bottom: 16px;
}

@media (max-width: 900px) {
  .sidebar {
    width: 64px !important;
  }

  .brand-text,
  .sidebar :deep(.el-menu-item span) {
    display: none;
  }
}
</style>
