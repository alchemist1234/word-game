import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { authApi } from '@/api/admin'
import { ApiError, clearToken, getToken, setToken } from '@/api/client'
import type { AdminPrincipal } from '@/types/api'

/** 登录态：token 存 sessionStorage，关闭标签页即失效（技术设计 §11.3） */
export const useAuthStore = defineStore('auth', () => {
  const token = ref<string | null>(getToken())
  const admin = ref<AdminPrincipal | null>(null)
  // 并发导航/首屏恢复共用同一次请求，避免后来者读到 admin 仍为 null
  let restoreInFlight: Promise<void> | null = null

  const isLoggedIn = computed(() => token.value !== null)
  const permissions = computed(() => admin.value?.permissions ?? [])

  function hasPermission(permission: string): boolean {
    return permissions.value.includes(permission)
  }

  async function login(username: string, password: string): Promise<void> {
    const result = await authApi.login(username, password)
    setToken(result.token)
    token.value = result.token
    admin.value = result.admin
  }

  async function restore(): Promise<void> {
    if (!token.value || admin.value) return
    if (restoreInFlight) return restoreInFlight
    restoreInFlight = (async () => {
      try {
        const principal = await authApi.me()
        // 请求期间可能已被 401 处理器登出，避免把主体写回已清理的会话
        if (token.value) admin.value = principal
      } catch (error) {
        // 仅令牌失效才清理会话；网络抖动保留 token，允许用户重试
        if (
          error instanceof ApiError &&
          (error.status === 401 || error.status === 403)
        ) {
          logout()
        }
      } finally {
        restoreInFlight = null
      }
    })()
    return restoreInFlight
  }

  function logout(): void {
    clearToken()
    token.value = null
    admin.value = null
  }

  return {
    token,
    admin,
    permissions,
    isLoggedIn,
    hasPermission,
    login,
    restore,
    logout,
  }
})
