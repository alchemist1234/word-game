/** 轻量 fetch 封装：统一 token、错误码与 401 处理（对齐玩家端 readJson 风格） */

const TOKEN_KEY = 'word-game.admin.token'
const API_BASE = '/api/admin'

export class ApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

type AuthEventHandler = () => void
let unauthorizedHandler: AuthEventHandler | null = null
let mfaRequiredHandler: AuthEventHandler | null = null

export function setUnauthorizedHandler(handler: AuthEventHandler): void {
  unauthorizedHandler = handler
}

/** 策略要求开启 MFA 时，引导到账号安全页而不是停留在报错 */
export function setMfaRequiredHandler(handler: AuthEventHandler): void {
  mfaRequiredHandler = handler
}

export function getToken(): string | null {
  return sessionStorage.getItem(TOKEN_KEY)
}

export function setToken(token: string): void {
  sessionStorage.setItem(TOKEN_KEY, token)
}

export function clearToken(): void {
  sessionStorage.removeItem(TOKEN_KEY)
}

interface ErrorBody {
  code?: unknown
  message?: unknown
  statusCode?: unknown
}

function fallbackMessage(status: number): string {
  if (status === 401) return '登录状态已失效，请重新登录'
  if (status === 403) return '当前账号无此操作权限'
  if (status === 404) return '未找到对应数据'
  if (status === 409) return '数据状态已变化，请刷新后重试'
  if (status === 429) return '请求过于频繁，请稍后再试'
  if (status >= 500) return '服务端开小差了，请稍后再试'
  return '请求失败，请稍后再试'
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text()
  if (!text) return null
  try {
    return JSON.parse(text) as unknown
  } catch {
    return null
  }
}

function toError(status: number, body: unknown): ApiError {
  if (body && typeof body === 'object') {
    const record = body as ErrorBody
    const message =
      typeof record.message === 'string' && record.message.length > 0
        ? record.message
        : fallbackMessage(status)
    const code = typeof record.code === 'string' ? record.code : `HTTP_${status}`
    return new ApiError(status, code, message)
  }
  return new ApiError(status, `HTTP_${status}`, fallbackMessage(status))
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  headers.set('Accept', 'application/json')
  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  const token = getToken()
  if (token) headers.set('Authorization', `Bearer ${token}`)

  let response: Response
  try {
    response = await fetch(`${API_BASE}${path}`, { ...init, headers })
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', '网络连接失败，请检查服务是否已启动')
  }

  const body = await readJson(response)
  if (!response.ok) {
    // 登录接口的 401 交给页面提示，其余 401 统一清理会话
    // （多标签页登出后本地已无 token，同样需要回到登录页）
    if (
      response.status === 401 &&
      !path.startsWith('/auth/login') &&
      !path.startsWith('/auth/mfa')
    ) {
      clearToken()
      unauthorizedHandler?.()
    }
    const error = toError(response.status, body)
    if (error.code === 'MFA_REQUIRED') mfaRequiredHandler?.()
    throw error
  }
  return body as T
}

export const http = {
  get<T>(path: string): Promise<T> {
    return request<T>(path, { method: 'GET' })
  },
  post<T>(path: string, body?: unknown): Promise<T> {
    return request<T>(path, {
      method: 'POST',
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  },
  patch<T>(path: string, body: unknown): Promise<T> {
    return request<T>(path, { method: 'PATCH', body: JSON.stringify(body) })
  },
  delete<T>(path: string): Promise<T> {
    return request<T>(path, { method: 'DELETE' })
  },
}

/** 查询串构造：跳过 undefined / 空串 */
export function buildQuery(params: object): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
      continue
    }
    if (value === '') continue
    search.set(key, String(value))
  }
  const query = search.toString()
  return query ? `?${query}` : ''
}
