import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { authApi } from '@/api/admin'
import {
  clearToken,
  getToken,
  setToken,
} from '@/api/client'
import type { AdminPrincipal } from '@/types/api'

/** 登录态：token 存 sessionStorage，关闭标签页即失效（技术设计 §11.3） */
export const useAuthStore = defineStore('auth', () => {
  const token = ref<string | null>(getToken())
  const admin = ref<AdminPrincipal | null>(null)
  const restoring = ref(false)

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
    if (!token.value || admin.value || restoring.value) return
    restoring.value = true
    try {
      admin.value = await authApi.me()
    } catch {
      logout()
    } finally {
      restoring.value = false
    }
  }

  function logout(): void {
    clearToken()
    token.value = null
    admin.value = null
  }

  function applyPrincipal(principal: AdminPrincipal): void {
    admin.value = principal
  }

  return {
    token,
    admin,
    permissions,
    isLoggedIn,
    restoring,
    hasPermission,
    login,
    restore,
    logout,
    applyPrincipal,
  }
})
