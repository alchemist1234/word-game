const dateTimeFormatter = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
})

/** 后端统一 UTC 存储，展示按 CST（Asia/Shanghai） */
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  return dateTimeFormatter.format(date).replace(/\//g, '-')
}

export function formatFrequency(value: number): string {
  if (!Number.isFinite(value)) return '-'
  return value.toFixed(6)
}

export type TagType = 'primary' | 'success' | 'info' | 'warning' | 'danger'

export const WORD_APPLY_STATUS_LABELS: Record<string, string> = {
  pending: '待审核',
  auto_merged: '自动入库待复核',
  approved: '已通过',
  rejected: '已驳回',
}

export const WORD_APPLY_STATUS_TAGS: Record<string, TagType> = {
  pending: 'warning',
  auto_merged: 'info',
  approved: 'success',
  rejected: 'danger',
}

export const ROLE_LABELS: Record<string, string> = {
  super_admin: '超级管理员',
  reviewer: '审核员',
  analyst: '分析员',
  user_operator: '用户运营',
  economy_operator: '经济运营',
  content_operator: '内容运营',
  support: '客服',
}

export const ROLE_TAGS: Record<string, TagType> = {
  super_admin: 'danger',
  reviewer: 'primary',
  analyst: 'info',
  user_operator: 'success',
  economy_operator: 'warning',
  content_operator: 'success',
  support: 'primary',
}

export const SOURCE_LABELS: Record<string, string> = {
  game: '对局证据',
  manual: '手动申请',
}

export const RARITY_LABELS: Record<string, string> = {
  common: '常见',
  normal: '一般',
  rare: '罕见',
  idiom: '成语',
}

export const CATEGORY_LABELS: Record<string, string> = {
  abuse: '辱骂',
  ad: '广告',
  violence: '暴力',
  other: '其他',
}

export const AUDIT_ACTION_OPTIONS = [
  'auth.login.success',
  'auth.login.failed',
  'auth.password.change',
  'admin_user.create',
  'admin_user.update',
  'admin_user.disable',
  'admin_user.enable',
  'admin_user.reset_password',
  'word_apply.approve',
  'word_apply.reject',
  'sensitive_word.create',
  'sensitive_word.update',
  'sensitive_word.enable',
  'sensitive_word.disable',
  'sensitive_word.delete',
  'sensitive_word.refresh',
  'dictionary.refresh',
  'config.draft_create',
  'config.draft_update',
  'config.publish',
  'config.rollback',
  'config.archive',
  'report.assign',
  'report.resolve',
  'ticket.assign',
  'ticket.reply',
  'ticket.status',
  'user.restrict',
  'user.restrict_revoke',
  'user.nickname',
  'user.force_logout',
  'user.note',
  'economy.adjust',
  'economy.adjust_request',
  'economy.approve',
  'economy.reject',
  'mail.create',
  'mail.update',
  'mail.send',
  'mail.cancel',
  'announcement.create',
  'announcement.update',
  'announcement.publish',
  'announcement.archive',
]

export const AUDIT_TARGET_OPTIONS = [
  'admin_user',
  'word_apply',
  'sensitive_word',
  'dictionary',
  'config',
  'report',
  'ticket',
  'user',
  'mail',
  'announcement',
]


export const REPORT_STATUS_LABELS: Record<string, string> = {
  pending: '待处理',
  processing: '处理中',
  resolved: '已处理',
  rejected: '已驳回',
}

export const REPORT_STATUS_TAGS: Record<string, TagType> = {
  pending: 'warning',
  processing: 'primary',
  resolved: 'success',
  rejected: 'info',
}

export const REPORT_TARGET_LABELS: Record<string, string> = {
  user: '用户',
  word: '词条',
  match: '对局',
  other: '其他',
}

export const REPORT_REASON_LABELS: Record<string, string> = {
  abuse: '辱骂',
  cheat: '作弊',
  spam: '广告',
  other: '其他',
}

export const SUPPORT_PRIORITY_LABELS: Record<string, string> = {
  low: '低',
  normal: '普通',
  high: '高',
}

export const SUPPORT_PRIORITY_TAGS: Record<string, TagType> = {
  low: 'info',
  normal: 'primary',
  high: 'danger',
}

export const TICKET_STATUS_LABELS: Record<string, string> = {
  open: '待处理',
  processing: '处理中',
  waiting_user: '等待用户',
  closed: '已关闭',
}

export const TICKET_STATUS_TAGS: Record<string, TagType> = {
  open: 'warning',
  processing: 'primary',
  waiting_user: 'success',
  closed: 'info',
}

export const TICKET_CATEGORY_LABELS: Record<string, string> = {
  recharge: '充值',
  bug: '故障',
  ban_appeal: '封禁申诉',
  suggestion: '建议',
  other: '其他',
}


export const RESTRICTION_TYPE_LABELS: Record<string, string> = {
  ban: '封禁',
  login_block: '登录限制',
  mute: '禁言',
}

export const RESTRICTION_STATUS_LABELS: Record<string, string> = {
  active: '生效中',
  revoked: '已解除',
}


export const LEDGER_CURRENCY_LABELS: Record<string, string> = {
  coins: '金币',
  diamonds: '钻石',
  stamina: '体力',
}

export const LEDGER_SOURCE_LABELS: Record<string, string> = {
  admin_adjust: '管理端调整',
  mail: '邮件奖励',
}

export const LEDGER_STATUS_LABELS: Record<string, string> = {
  applied: '已生效',
  pending_approval: '待复核',
  rejected: '已驳回',
}

export const MAIL_STATUS_LABELS: Record<string, string> = {
  draft: '草稿',
  scheduled: '定时',
  sent: '已发送',
  cancelled: '已取消',
}

export const MAIL_STATUS_TAGS: Record<string, TagType> = {
  draft: 'info',
  scheduled: 'warning',
  sent: 'success',
  cancelled: 'danger',
}

export const ANNOUNCEMENT_STATUS_LABELS: Record<string, string> = {
  draft: '草稿',
  published: '已发布',
  archived: '已归档',
}

export const ANNOUNCEMENT_STATUS_TAGS: Record<string, TagType> = {
  draft: 'info',
  published: 'success',
  archived: 'warning',
}
