import {
  ADMIN_PERMISSIONS,
  ADMIN_ROLES,
  type AdminPermission,
  type AdminRole,
} from './admin-principal'

/**
 * 兼容映射：RBAC 表不可用（未跑 migration / 加载失败）时按 legacy role 兜底。
 * P1 起权限以 admin_role_permissions 为唯一真源，本表仅用于降级。
 */
const LEGACY_ROLE_PERMISSIONS: Record<AdminRole, ReadonlySet<string>> = {
  super_admin: new Set(['*']),
  reviewer: new Set<AdminPermission>([
    'dashboard.read',
    'word_apply.read',
    'word_apply.review',
    'dictionary.read',
    'dictionary.disable',
    'sensitive_word.read',
    'sensitive_word.write',
    'sensitive_word.refresh',
    'audit.read',
  ]),
  analyst: new Set<AdminPermission>([
    'dashboard.read',
    'word_apply.read',
    'dictionary.read',
    'sensitive_word.read',
    'audit.read',
    'user.read',
    'economy.read',
    'config.read',
    'activity.read',
    'shop.read',
    'order.read',
    'report.read',
    'ticket.read',
    'analytics.read',
    'analytics.export',
  ]),
  user_operator: new Set<AdminPermission>([
    'dashboard.read',
    'user.read',
    'user.ban',
    'user.nickname',
    'user.force_logout',
  ]),
  economy_operator: new Set<AdminPermission>([
    'dashboard.read',
    'user.read',
    'economy.read',
    'economy.adjust',
    'audit.read',
  ]),
  content_operator: new Set<AdminPermission>([
    'dashboard.read',
    'dictionary.read',
    'config.read',
    'config.edit',
    'config.publish',
    'config.rollback',
    'activity.read',
    'activity.manage',
    'redeem.manage',
  ]),
  support: new Set<AdminPermission>([
    'dashboard.read',
    'user.read',
    'report.read',
    'report.handle',
    'ticket.read',
    'ticket.handle',
  ]),
}

export function isAdminRole(value: unknown): value is AdminRole {
  return typeof value === 'string' && (ADMIN_ROLES as readonly string[]).includes(value)
}

export function permissionsForRole(role: AdminRole): AdminPermission[] {
  const granted = LEGACY_ROLE_PERMISSIONS[role]
  if (granted.has('*')) return [...ADMIN_PERMISSIONS]
  return ADMIN_PERMISSIONS.filter((permission) => granted.has(permission))
}

/** 多角色权限并集；传入空数组时返回空权限 */
export function permissionsForRoles(roles: readonly AdminRole[]): AdminPermission[] {
  const granted = new Set<string>()
  for (const role of roles) {
    const set = LEGACY_ROLE_PERMISSIONS[role]
    if (set.has('*')) return [...ADMIN_PERMISSIONS]
    for (const permission of set) granted.add(permission)
  }
  return [...ADMIN_PERMISSIONS].filter((permission) => granted.has(permission))
}

export function isPermission(value: unknown): value is AdminPermission {
  return (
    typeof value === 'string' &&
    (ADMIN_PERMISSIONS as readonly string[]).includes(value)
  )
}

export function hasPermission(
  permissions: readonly string[],
  permission: AdminPermission,
): boolean {
  return permissions.includes('*') || permissions.includes(permission)
}
