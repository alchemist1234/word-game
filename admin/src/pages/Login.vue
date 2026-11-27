<template>
  <div class="login-page">
    <div class="login-panel">
      <div class="login-brand">
        <span class="login-mark">字</span>
        <div>
          <h1>字海寻词 · 运营管理端</h1>
          <p>内容审核与词库运营（P0）</p>
        </div>
      </div>

      <el-form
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

      <p class="login-tip">
        连续 5 次密码错误将锁定 15 分钟；如账号被禁用请联系超级管理员。
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
import { useAuthStore } from '@/stores/auth'
import { ApiError } from '@/api/client'

const auth = useAuthStore()
const router = useRouter()
const route = useRoute()

const formRef = ref<FormInstance>()
const submitting = ref(false)
const errorMessage = ref('')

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
    await auth.login(form.username.trim(), form.password)
    ElMessage.success('登录成功')
    await router.replace(redirectTarget())
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.status === 401) errorMessage.value = '用户名或密码错误'
      else if (error.code === 'ADMIN_DISABLED') errorMessage.value = error.message
      else if (error.status === 429) errorMessage.value = error.message
      else errorMessage.value = error.message
    } else {
      errorMessage.value = '登录失败，请稍后再试'
    }
    form.password = ''
  } finally {
    submitting.value = false
  }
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
</style>
