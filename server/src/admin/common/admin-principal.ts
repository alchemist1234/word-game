/** 管理端角色与权限点（P1 细化 RBAC 后的完整目录；`admin_users.role` 保留为兼容字段） */

export const ADMIN_ROLES = [
  'super_admin',
  'reviewer',
  'analyst',
  'user_operator',
  'economy_operator',
  'content_operator',
  'support',
] as const
export type AdminRole = (typeof ADMIN_ROLES)[number]

/** 强制开启 MFA 的角色（技术设计 §14.3） */
export const MFA_REQUIRED_ROLES: readonly AdminRole[] = [
  'super_admin',
  'economy_operator',
]

export const ADMIN_ROLE_NAMES: Record<AdminRole, string> = {
  super_admin: '超级管理员',
  reviewer: '审核员',
  analyst: '分析员',
  user_operator: '用户运营',
  economy_operator: '经济运营',
  content_operator: '内容运营',
  support: '客服',
}

export const ADMIN_PERMISSIONS = [
  // 看板
  'dashboard.read',
  // 收词审核
  'word_apply.read',
  'word_apply.review',
  // 词库
  'dictionary.read',
  'dictionary.refresh',
  'dictionary.review',
  'dictionary.disable',
  // 敏感词
  'sensitive_word.read',
  'sensitive_word.write',
  'sensitive_word.refresh',
  // 用户
  'user.read',
  'user.ban',
  'user.nickname',
  'user.force_logout',
  'user.note',
  'user.mail',
  'announcement.read',
  'announcement.manage',
  // 经济
  'economy.read',
  'economy.adjust',
  'economy.approve_large',
  // 内容配置
  'config.read',
  'config.edit',
  'config.publish',
  'config.rollback',
  // 活动 / 兑换码
  'activity.read',
  'activity.manage',
  'redeem.manage',
  // 商业化
  'shop.read',
  'shop.manage',
  'order.read',
  'order.refund',
  // 客服
  'report.read',
  'report.handle',
  'ticket.read',
  'ticket.handle',
  // 数据
  'analytics.read',
  'analytics.export',
  // 系统
  'admin.manage',
  'role.manage',
  'security.manage',
  'audit.read',
] as const
export type AdminPermission = (typeof ADMIN_PERMISSIONS)[number]

export const ADMIN_PERMISSION_NAMES: Record<AdminPermission, string> = {
  'dashboard.read': '查看看板',
  'word_apply.read': '查看收词申请',
  'word_apply.review': '审核收词申请',
  'dictionary.read': '查看词库',
  'dictionary.refresh': '重建词库缓存',
  'dictionary.review': '审核词条变更',
  'dictionary.disable': '下架/替换词条',
  'sensitive_word.read': '查看敏感词',
  'sensitive_word.write': '维护敏感词',
  'sensitive_word.refresh': '重建敏感词索引',
  'user.read': '查看用户',
  'user.ban': '封禁/解封用户',
  'user.nickname': '修改用户昵称',
  'user.force_logout': '强制用户下线',
  'user.note': '添加用户备注',
  'user.mail': '发送游戏内邮件',
  'announcement.read': '查看公告',
  'announcement.manage': '管理公告',
  'economy.read': '查看经济数据',
  'economy.adjust': '调整货币/体力',
  'economy.approve_large': '复核大额调整',
  'config.read': '查看配置',
  'config.edit': '编辑配置草稿',
  'config.publish': '发布配置',
  'config.rollback': '回滚配置',
  'activity.read': '查看活动',
  'activity.manage': '管理活动',
  'redeem.manage': '管理兑换码',
  'shop.read': '查看商店',
  'shop.manage': '管理商店',
  'order.read': '查看订单',
  'order.refund': '订单退款',
  'report.read': '查看举报',
  'report.handle': '处理举报',
  'ticket.read': '查看工单',
  'ticket.handle': '处理工单',
  'analytics.read': '查看分析数据',
  'analytics.export': '导出分析数据',
  'admin.manage': '管理管理员账号',
  'role.manage': '管理角色与权限',
  'security.manage': '管理安全策略',
  'audit.read': '查看审计日志',
}

export interface AdminPrincipal {
  id: number
  username: string
  displayName: string
  /** 兼容字段：admin_users.role（主角色） */
  role: AdminRole
  /** RBAC 角色码（可能多角色） */
  roleCodes: AdminRole[]
  permissions: AdminPermission[]
  mfaEnabled: boolean
}

/** JWT payload（技术设计 §5.2 / §14.3） */
export interface AdminJwtPayload {
  sub: number
  role: AdminRole
  type: 'admin'
  ver: number
  iat?: number
  exp?: number
}

/** MFA 一次性票据（5 分钟） */
export interface AdminMfaTicketPayload {
  sub: number
  type: 'admin-mfa'
  ver: number
  /** 一次性票据 id，成功换取 token 后在 Redis 标记已用 */
  jti: string
  iat?: number
  exp?: number
}

/** 管理端请求的最小结构类型，避免依赖 express 类型 */
export interface AdminRequestMeta {
  ip?: string
  headers?: Record<string, string | string[] | undefined>
}
