<template>
  <div class="login-page">
    <div class="login-panel">
      <div class="login-brand">
        <span class="login-mark">字</span>
        <div>
          <h1>字海寻词 · 运营管理端</h1>
          <p>{{ step === 'mfa' ? '二次验证' : '内容审核与词库运营' }}</p>
        </div>
      </div>

      <el-form
        v-if="step === 'credentials'"
        ref="formRef"
        :model="form"
        :rules="rules"
        label-position="top"
        @submit.prevent="submit"
      >
        <el-form-item label="登录名" prop="username">
          <el-input
            v-model="form.username"
            autocomplete="username"
            placeholder="请输入管理员登录名"
            size="large"
          />
        </el-form-item>
        <el-form-item label="密码" prop="password">
          <el-input
            v-model="form.password"
            type="password"
            show-password
            autocomplete="current-password"
            placeholder="请输入密码"
            size="large"
          />
        </el-form-item>
        <el-alert
          v-if="errorMessage"
          :title="errorMessage"
          type="error"
          :closable="false"
          show-icon
          class="login-error"
        />
        <el-button
          type="primary"
          size="large"
          class="login-submit"
          :loading="submitting"
          native-type="submit"
        >
          登录
        </el-button>
      </el-form>

      <el-form v-else label-position="top" @submit.prevent="submitMfa">
        <p class="mfa-hint">
          请输入管理员「<strong>{{ form.username }}</strong>」的 6 位动态验证码；
          验证器丢失时可使用一次性恢复码。
        </p>
        <el-form-item label="动态验证码 / 恢复码">
          <el-input
            ref="mfaInput"
            v-model="mfaCode"
            maxlength="16"
            placeholder="6 位动态码，或 XXXX-XXXX 恢复码"
            size="large"
            autocomplete="one-time-code"
          />
        </el-form-item>
        <el-alert
          v-if="mfaError"
          :title="mfaError"
          type="error"
          :closable="false"
          show-icon
          class="login-error"
        />
        <el-button
          type="primary"
          size="large"
          class="login-submit"
          :loading="mfaSubmitting"
          native-type="submit"
        >
          验证并登录
        </el-button>
        <el-button link class="mfa-back" @click="backToCredentials">
          返回重新输入密码
        </el-button>
      </el-form>

      <p class="login-tip">
        连续 5 次密码错误将锁定 15 分钟；如账号被禁用请联系超级管理员。
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { nextTick, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
import { useAuthStore } from '@/stores/auth'
import { ApiError } from '@/api/client'

const auth = useAuthStore()
const router = useRouter()
const route = useRoute()

const step = ref<'credentials' | 'mfa'>('credentials')
const formRef = ref<FormInstance>()
const submitting = ref(false)
const errorMessage = ref('')
const mfaTicket = ref('')
const mfaCode = ref('')
const mfaSubmitting = ref(false)
const mfaError = ref('')
const mfaInput = ref<{ focus: () => void } | null>(null)

const form = reactive({
  username: '',
  password: '',
})

const rules: FormRules = {
  username: [{ required: true, message: '请输入登录名', trigger: 'blur' }],
  password: [{ required: true, message: '请输入密码', trigger: 'blur' }],
}

function redirectTarget(): string {
  const redirect = route.query.redirect
  return typeof redirect === 'string' && redirect.startsWith('/') ? redirect : '/dashboard'
}

function describeLoginError(error: unknown): string {
  if (!(error instanceof ApiError)) return '登录失败，请稍后再试'
  if (error.status === 401) return '用户名或密码错误'
  return error.message
}

async function submit(): Promise<void> {
  // 表单隐式提交与重复点击只允许一个请求在处理
  if (submitting.value) return
  const instance = formRef.value
  if (!instance) return
  try {
    await instance.validate()
  } catch {
    return
  }
  submitting.value = true
  errorMessage.value = ''
  try {
    const challenge = await auth.login(form.username.trim(), form.password)
    if (challenge) {
      mfaTicket.value = challenge.mfaTicket
      mfaCode.value = ''
      mfaError.value = ''
      step.value = 'mfa'
      await nextTick()
      mfaInput.value?.focus()
      return
    }
    ElMessage.success('登录成功')
    await router.replace(redirectTarget())
  } catch (error) {
    errorMessage.value = describeLoginError(error)
    form.password = ''
  } finally {
    submitting.value = false
  }
}

async function submitMfa(): Promise<void> {
  if (mfaSubmitting.value) return
  const code = mfaCode.value.trim()
  if (code.length < 6) {
    mfaError.value = '请输入 6 位动态验证码或恢复码'
    return
  }
  mfaSubmitting.value = true
  mfaError.value = ''
  try {
    await auth.loginWithMfa(mfaTicket.value, code)
    ElMessage.success('登录成功')
    await router.replace(redirectTarget())
  } catch (error) {
    // 票据过期后在本步重试必然失败，退回密码步骤重新获取
    if (error instanceof ApiError && error.code === 'INVALID_MFA_TICKET') {
      errorMessage.value = error.message
      backToCredentials()
      return
    }
    mfaError.value =
      error instanceof ApiError ? error.message : '验证失败，请稍后再试'
    mfaCode.value = ''
  } finally {
    mfaSubmitting.value = false
  }
}

function backToCredentials(): void {
  step.value = 'credentials'
  form.password = ''
  mfaCode.value = ''
  mfaError.value = ''
}
</script>

<style scoped>
.login-page {
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  background: linear-gradient(135deg, #1f2d3d 0%, #2b6cb0 100%);
  padding: 24px;
}

.login-panel {
  width: 100%;
  max-width: 400px;
  background: #fff;
  border-radius: 12px;
  padding: 32px 28px 24px;
  box-shadow: 0 16px 40px rgb(15 27 42 / 35%);
}

.login-brand {
  display: flex;
  gap: 12px;
  align-items: center;
  margin-bottom: 24px;
}

.login-mark {
  width: 44px;
  height: 44px;
  border-radius: 10px;
  background: #2b6cb0;
  color: #fff;
  font-size: 22px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.login-brand h1 {
  margin: 0;
  font-size: 18px;
}

.login-brand p {
  margin: 4px 0 0;
  color: var(--admin-text-muted);
  font-size: 12px;
}

.login-error {
  margin-bottom: 16px;
}

.login-submit {
  width: 100%;
}

.login-tip {
  margin: 16px 0 0;
  color: var(--admin-text-muted);
  font-size: 12px;
  line-height: 1.6;
}

.mfa-hint {
  margin: 0 0 16px;
  color: #606266;
  font-size: 13px;
  line-height: 1.7;
}

.mfa-back {
  margin-top: 12px;
  width: 100%;
}
</style>
