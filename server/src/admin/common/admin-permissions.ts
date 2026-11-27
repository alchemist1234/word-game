import {
  ADMIN_PERMISSIONS,
  type AdminPermission,
  type AdminRole,
} from './admin-principal'

/**
 * P0 静态「角色 → 权限点」映射。
 * super_admin 用 '*' 表示全量，对外展开为具体权限码，方便前端菜单判断。
 */
const ROLE_PERMISSIONS: Record<AdminRole, ReadonlySet<string>> = {
  super_admin: new Set(['*']),
  reviewer: new Set<AdminPermission>([
    'dashboard.read',
    'word_apply.read',
    'word_apply.review',
    'dictionary.read',
    'sensitive_word.read',
    'sensitive_word.write',
    'audit.read',
  ]),
  analyst: new Set<AdminPermission>([
    'dashboard.read',
    'word_apply.read',
    'dictionary.read',
    'sensitive_word.read',
    'audit.read',
  ]),
}

export function isAdminRole(value: unknown): value is AdminRole {
  return value === 'super_admin' || value === 'reviewer' || value === 'analyst'
}

export function permissionsForRole(role: AdminRole): AdminPermission[] {
  const granted = ROLE_PERMISSIONS[role]
  if (granted.has('*')) return [...ADMIN_PERMISSIONS]
  return ADMIN_PERMISSIONS.filter((permission) => granted.has(permission))
}

export function hasPermission(
  permissions: readonly string[],
  permission: AdminPermission,
): boolean {
  return permissions.includes('*') || permissions.includes(permission)
}
