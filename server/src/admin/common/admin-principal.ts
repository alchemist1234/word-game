/** 管理端角色与权限点（对齐技术设计 §5.3；P1 切换 RBAC 表时只替换权限解析器） */

export const ADMIN_ROLES = ['super_admin', 'reviewer', 'analyst'] as const
export type AdminRole = (typeof ADMIN_ROLES)[number]

export const ADMIN_PERMISSIONS = [
  'dashboard.read',
  'word_apply.read',
  'word_apply.review',
  'dictionary.read',
  'dictionary.refresh',
  'sensitive_word.read',
  'sensitive_word.write',
  'sensitive_word.refresh',
  'audit.read',
  'admin.manage',
] as const
export type AdminPermission = (typeof ADMIN_PERMISSIONS)[number]

export interface AdminPrincipal {
  id: number
  username: string
  displayName: string
  role: AdminRole
  permissions: AdminPermission[]
}

/** JWT payload（技术设计 §5.2） */
export interface AdminJwtPayload {
  sub: number
  role: AdminRole
  type: 'admin'
  ver: number
  iat?: number
  exp?: number
}

/** 管理端请求的最小结构类型，避免依赖 express 类型 */
export interface AdminRequestMeta {
  ip?: string
  headers?: Record<string, string | string[] | undefined>
}

export interface AdminRequest extends AdminRequestMeta {
  admin: AdminPrincipal
  headers: Record<string, string | string[] | undefined>
}
