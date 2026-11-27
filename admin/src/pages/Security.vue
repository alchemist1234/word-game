<template>
  <div>
    <PageHeader
      title="账号安全"
      description="二次验证（TOTP）用于保护高权限操作；密钥只加密存储，恢复码只保存哈希。"
    >
      <template #actions>
        <el-button :loading="loading" @click="load">刷新</el-button>
      </template>
    </PageHeader>

    <el-alert
      v-if="status && status.required && !status.enabled"
      type="error"
      :closable="false"
      show-icon
      title="当前角色必须开启二次验证"
      class="required-alert"
    >
      {{ status.enforced ? '未开启前无法调用其他管理接口。' : '当前环境未强制拦截，但建议立即开启。' }}
    </el-alert>

    <div class="page-card">
      <el-descriptions :column="2" border size="small">
        <el-descriptions-item label="状态">
          <el-tag :type="status?.enabled ? 'success' : 'info'" size="small">
            {{ status?.enabled ? '已开启' : '未开启' }}
          </el-tag>
        </el-descriptions-item>
        <el-descriptions-item label="账号">
          {{ auth.admin?.displayName || auth.admin?.username || '-' }}
          <span class="muted">@{{ auth.admin?.username }}</span>
        </el-descriptions-item>
        <el-descriptions-item label="开启时间">
          {{ formatDateTime(status?.enabledAt) }}
        </el-descriptions-item>
        <el-descriptions-item label="剩余恢复码">
          {{ status?.enabled ? status.recoveryCodesLeft : '-' }}
        </el-descriptions-item>
      </el-descriptions>

      <div class="actions">
        <el-button v-if="!status?.enabled" type="primary" :loading="settingUp" @click="beginSetup">
          开启二次验证
        </el-button>
        <template v-else>
          <el-button type="warning" plain @click="openRegenerate">重新生成恢复码</el-button>
          <el-button type="danger" plain @click="openDisable">关闭二次验证</el-button>
        </template>
      </div>

      <p class="hint">
        支持 Google Authenticator、1Password、Microsoft Authenticator 等 TOTP 应用。
        开启/关闭二次验证需要输入当前密码与动态验证码；重新生成恢复码需要输入当前密码。
      </p>
    </div>

    <!-- 首次开启 -->
    <el-dialog v-model="setupVisible" title="开启二次验证" width="560px" :close-on-click-modal="false">
      <template v-if="setup">
        <el-alert
          type="warning"
          :closable="false"
          show-icon
          title="请立即保存密钥与恢复码，页面关闭后恢复码不再展示"
          class="setup-alert"
        />
        <el-descriptions :column="1" border size="small">
          <el-descriptions-item label="密钥">
            <span class="mono secret">{{ setup.secret }}</span>
            <el-button link type="primary" @click="copy(setup.secret)">复制</el-button>
          </el-descriptions-item>
          <el-descriptions-item label="otpauth 链接">
            <span class="mono uri">{{ setup.otpauthUri }}</span>
            <el-button link type="primary" @click="copy(setup.otpauthUri)">复制</el-button>
          </el-descriptions-item>
          <el-descriptions-item label="恢复码（一次性）">
            <div class="recovery-grid">
              <span v-for="code in setup.recoveryCodes" :key="code" class="mono">
                {{ code }}
              </span>
            </div>
            <el-button link type="primary" @click="copy(setup.recoveryCodes.join('\n'))">
              复制全部
            </el-button>
          </el-descriptions-item>
        </el-descriptions>

        <el-form label-position="top" class="enable-form" @submit.prevent="submitEnable">
          <el-form-item label="当前密码">
            <el-input
              v-model="enablePassword"
              type="password"
              show-password
              autocomplete="current-password"
              placeholder="用于确认是账号本人操作"
            />
          </el-form-item>
          <el-form-item label="输入验证器当前 6 位动态码以完成绑定">
            <el-input
              v-model="enableCode"
              maxlength="6"
              placeholder="6 位动态码"
              autocomplete="one-time-code"
            />
          </el-form-item>
        </el-form>
      </template>
      <template #footer>
        <el-button @click="setupVisible = false">稍后再说</el-button>
        <el-button
          type="primary"
          :loading="enabling"
          :disabled="enableCode.length !== 6 || enablePassword.length === 0"
          @click="submitEnable"
        >
          确认开启
        </el-button>
      </template>
    </el-dialog>

    <!-- 重新生成恢复码 -->
    <el-dialog v-model="regenerateVisible" title="重新生成恢复码" width="440px">
      <el-form label-position="top">
        <el-form-item label="当前密码">
          <el-input v-model="passwordForAction" type="password" show-password autocomplete="current-password" />
        </el-form-item>
      </el-form>
      <el-alert
        type="info"
        :closable="false"
        show-icon
        title="原有恢复码将全部失效，新恢复码仅展示一次"
      />
      <template #footer>
        <el-button @click="regenerateVisible = false">取消</el-button>
        <el-button type="primary" :loading="submittingAction" @click="submitRegenerate">
          确认生成
        </el-button>
      </template>
    </el-dialog>

    <!-- 关闭 -->
    <el-dialog v-model="disableVisible" title="关闭二次验证" width="460px">
      <el-alert
        type="warning"
        :closable="false"
        show-icon
        title="关闭后登录仅需密码，建议仅在更换验证器时临时关闭"
        class="setup-alert"
      />
      <el-form label-position="top">
        <el-form-item label="当前密码">
          <el-input v-model="passwordForAction" type="password" show-password autocomplete="current-password" />
        </el-form-item>
        <el-form-item label="动态验证码">
          <el-input v-model="disableCode" maxlength="6" placeholder="6 位动态码" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="disableVisible = false">取消</el-button>
        <el-button type="danger" :loading="submittingAction" @click="submitDisable">
          确认关闭
        </el-button>
      </template>
    </el-dialog>

    <!-- 新恢复码展示 -->
    <el-dialog v-model="newCodesVisible" title="新的恢复码" width="520px">
      <el-alert
        type="warning"
        :closable="false"
        show-icon
        title="请立即保存，关闭后不再展示"
        class="setup-alert"
      />
      <div class="recovery-grid">
        <span v-for="code in newRecoveryCodes" :key="code" class="mono">{{ code }}</span>
      </div>
      <template #footer>
        <el-button type="primary" @click="newCodesVisible = false">我已保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import PageHeader from '@/components/PageHeader.vue'
import { mfaApi } from '@/api/admin'
import { ApiError } from '@/api/client'
import { useAuthStore } from '@/stores/auth'
import { formatDateTime } from '@/utils/format'
import type { MfaSetup, MfaStatus } from '@/types/api'

const auth = useAuthStore()

const loading = ref(false)
const status = ref<MfaStatus | null>(null)
const setup = ref<MfaSetup | null>(null)
const setupVisible = ref(false)
const settingUp = ref(false)
const enabling = ref(false)
const enableCode = ref('')
const enablePassword = ref('')
const regenerateVisible = ref(false)
const disableVisible = ref(false)
const passwordForAction = ref('')
const disableCode = ref('')
const submittingAction = ref(false)
const newCodesVisible = ref(false)
const newRecoveryCodes = ref<string[]>([])

function errorText(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback
}

async function load(): Promise<void> {
  loading.value = true
  try {
    status.value = await mfaApi.status()
    auth.setMfaEnabled(status.value.enabled)
  } catch (error) {
    ElMessage.error(errorText(error, '二次验证状态加载失败'))
  } finally {
    loading.value = false
  }
}

async function beginSetup(): Promise<void> {
  settingUp.value = true
  try {
    setup.value = await mfaApi.setup()
    enableCode.value = ''
    enablePassword.value = ''
    setupVisible.value = true
  } catch (error) {
    ElMessage.error(errorText(error, '生成 MFA 密钥失败'))
  } finally {
    settingUp.value = false
  }
}

async function submitEnable(): Promise<void> {
  if (enabling.value) return
  if (!/^\d{6}$/.test(enableCode.value)) {
    ElMessage.warning('请输入 6 位动态验证码')
    return
  }
  if (enablePassword.value.length === 0) {
    ElMessage.warning('请输入当前密码')
    return
  }
  enabling.value = true
  try {
    status.value = await mfaApi.enable(enablePassword.value, enableCode.value)
    auth.setMfaEnabled(status.value.enabled)
    setupVisible.value = false
    setup.value = null
    enablePassword.value = ''
    ElMessage.success('二次验证已开启')
  } catch (error) {
    ElMessage.error(errorText(error, '开启二次验证失败'))
  } finally {
    enabling.value = false
  }
}

function openRegenerate(): void {
  passwordForAction.value = ''
  regenerateVisible.value = true
}

async function submitRegenerate(): Promise<void> {
  if (submittingAction.value) return
  if (!passwordForAction.value) {
    ElMessage.warning('请输入当前密码')
    return
  }
  submittingAction.value = true
  try {
    const result = await mfaApi.regenerateRecoveryCodes(passwordForAction.value)
    passwordForAction.value = ''
    newRecoveryCodes.value = result.recoveryCodes
    regenerateVisible.value = false
    newCodesVisible.value = true
    await load()
  } catch (error) {
    ElMessage.error(errorText(error, '重新生成恢复码失败'))
  } finally {
    submittingAction.value = false
  }
}

function openDisable(): void {
  passwordForAction.value = ''
  disableCode.value = ''
  disableVisible.value = true
}

async function submitDisable(): Promise<void> {
  if (submittingAction.value) return
  if (!passwordForAction.value || !/^\d{6}$/.test(disableCode.value)) {
    ElMessage.warning('请输入密码和 6 位动态验证码')
    return
  }
  submittingAction.value = true
  try {
    await mfaApi.disable(passwordForAction.value, disableCode.value)
    passwordForAction.value = ''
    disableCode.value = ''
    disableVisible.value = false
    ElMessage.success('二次验证已关闭')
    await load()
  } catch (error) {
    ElMessage.error(errorText(error, '关闭二次验证失败'))
  } finally {
    submittingAction.value = false
  }
}

async function copy(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
    ElMessage.success('已复制')
  } catch {
    ElMessage.warning('复制失败，请手动选择文本')
  }
}

onMounted(() => {
  void load()
})
</script>

<style scoped>
.required-alert {
  margin-bottom: 16px;
}

.actions {
  display: flex;
  gap: 12px;
  margin-top: 16px;
  flex-wrap: wrap;
}

.hint {
  margin: 12px 0 0;
  color: var(--admin-text-muted);
  font-size: 12px;
  line-height: 1.7;
}

.setup-alert {
  margin-bottom: 12px;
}

.secret {
  letter-spacing: 1px;
  font-size: 13px;
}

.uri {
  font-size: 11px;
  word-break: break-all;
}

.recovery-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
  gap: 6px;
}

.enable-form {
  margin-top: 16px;
}
</style>
