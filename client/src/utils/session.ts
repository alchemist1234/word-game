import { clearToken } from '../api'
import { disconnectSocket } from '../api/socket'
import { useGameStore } from '../store/game'

/** 清理本地对局状态、挑战兜底、WS 与 token；不负责页面跳转。 */
export function clearSession(opts?: { keepPending?: boolean }): void {
  useGameStore().restart()
  if (!opts?.keepPending) uni.removeStorageSync('pendingChallenge')
  disconnectSocket()
  clearToken()
}

/** 统一登出：清理会话并回到登录页。 */
export function logout(): void {
  clearSession()
  uni.reLaunch({ url: '/pages/Login/index' })
}
