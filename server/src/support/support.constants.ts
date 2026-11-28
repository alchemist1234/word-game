/** 举报 / 工单枚举（技术设计 §16.2） */

export const REPORT_STATUSES = ['pending', 'processing', 'resolved', 'rejected'] as const
export type ReportStatus = (typeof REPORT_STATUSES)[number]

export const REPORT_TARGET_TYPES = ['user', 'word', 'match', 'other'] as const
export type ReportTargetType = (typeof REPORT_TARGET_TYPES)[number]

export const REPORT_REASONS = ['abuse', 'cheat', 'spam', 'other'] as const
export type ReportReason = (typeof REPORT_REASONS)[number]

export const SUPPORT_PRIORITIES = ['low', 'normal', 'high'] as const
export type SupportPriority = (typeof SUPPORT_PRIORITIES)[number]

export const TICKET_STATUSES = [
  'open',
  'processing',
  'waiting_user',
  'closed',
] as const
export type TicketStatus = (typeof TICKET_STATUSES)[number]

export const TICKET_CATEGORIES = [
  'recharge',
  'bug',
  'ban_appeal',
  'suggestion',
  'other',
] as const
export type TicketCategory = (typeof TICKET_CATEGORIES)[number]

export const TICKET_SENDER_TYPES = ['user', 'admin', 'system'] as const
export type TicketSenderType = (typeof TICKET_SENDER_TYPES)[number]

export const REPORT_RESOLVE_STATUSES = ['resolved', 'rejected'] as const
