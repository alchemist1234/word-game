/** 管理端 API 类型（对应 server/src/admin 的响应结构，禁止 any） */

export type AdminRole =
  | 'super_admin'
  | 'reviewer'
  | 'analyst'
  | 'user_operator'
  | 'economy_operator'
  | 'content_operator'
  | 'support'

export type AdminStatus = 'active' | 'disabled'

export interface AdminPrincipal {
  id: number
  username: string
  displayName: string
  role: AdminRole
  roleCodes: AdminRole[]
  status: AdminStatus
  permissions: string[]
  mfaEnabled: boolean
  lastLoginAt: string | null
  createdAt: string
}

export interface LoginResponse {
  token: string
  admin: AdminPrincipal
}

export interface MfaChallenge {
  mfaRequired: true
  mfaTicket: string
}

export type AdminLoginResult = LoginResponse | MfaChallenge

export interface MfaStatus {
  enabled: boolean
  enabledAt: string | null
  recoveryCodesLeft: number
  required: boolean
  enforced: boolean
}

export interface MfaSetup {
  secret: string
  otpauthUri: string
  recoveryCodes: string[]
}

export interface PageResult<T> {
  list: T[]
  total: number
  page: number
  pageSize: number
}

export type WordApplyStatus = 'pending' | 'auto_merged' | 'approved' | 'rejected'

export interface WordApplyGroupItem {
  word: string
  status: WordApplyStatus
  supporters: number
  applicationCount: number
  firstAppliedAt: string
  lastAppliedAt: string
  inDictionary: boolean
}

export interface CellPos {
  row: number
  col: number
}

export interface WordApplyApplication {
  id: number
  userId: number
  nickname: string | null
  source: string
  matchSessionId: string | null
  gridSeed: string | null
  gridSnapshot: string[][] | null
  cells: CellPos[] | null
  createdAt: string
}

export interface DictionaryItem {
  word: string
  length: number
  rarity: string
  tags: string[]
  meaning: string | null
  frequency: number
}

export interface WordApplyDetail {
  word: string
  status: WordApplyStatus
  supporters: number
  applicationCount: number
  dictionary: DictionaryItem | null
  applications: WordApplyApplication[]
  reviewedBy: number | null
  reviewedAt: string | null
  reviewNote: string | null
}

export interface WordApplyReviewResult {
  word: string
  status: WordApplyStatus
  dictionaryCreated: boolean
  dictionaryDeleted: boolean
  refreshWarning: boolean
  idempotent: boolean
}

export interface SensitiveWordItem {
  id: number
  word: string
  category: string
  enabled: boolean
  note: string | null
  createdBy: number | null
  createdAt: string
  updatedAt: string
}

export interface AdminUserItem {
  id: number
  username: string
  displayName: string
  role: AdminRole
  status: AdminStatus
  permissions: string[]
  lastLoginAt: string | null
  passwordChangedAt: string
  createdAt: string
}

export interface AuditLogItem {
  id: number
  adminId: number | null
  actorName: string
  action: string
  targetType: string | null
  targetId: string | null
  before: Record<string, unknown> | null
  after: Record<string, unknown> | null
  note: string | null
  ip: string | null
  userAgent: string | null
  createdAt: string
}

export interface DashboardSummary {
  usersTotal: number
  usersToday: number
  users7d: number
  collectedWords: number
  dictionaryTotal: number
  wordApplyPending: number
  wordApplyAutoMerged: number
  matchesToday: number
  dailyAttemptsToday: number
}

export interface DashboardTrendItem {
  date: string
  newUsers: number
  wordApplies: number
  matches: number
  foundWords: number
  dailyAttempts: number
}

export interface DashboardTrends {
  days: number
  items: DashboardTrendItem[]
}

export interface RefreshResult {
  ok: true
  words: number
  /** 词库版本（敏感词刷新等接口不返回） */
  version?: number
}

export type ConfigNamespace = 'levels' | 'items' | 'achievements' | 'ai_levels'

export interface ConfigNamespaceSummary {
  namespace: ConfigNamespace
  name: string
  description: string
  publishedVersion: number | null
  publishedAt: string | null
  draftVersion: number | null
  latestVersion: number | null
  versionCount: number
}

export interface ConfigVersionItem {
  id: number
  namespace: ConfigNamespace
  version: number
  status: 'draft' | 'published' | 'archived'
  checksum: string
  payloadSize: number
  createdBy: number | null
  createdByName: string | null
  createdAt: string
  publishedBy: number | null
  publishedByName: string | null
  publishedAt: string | null
  effectiveAt: string | null
  rollbackFrom: number | null
  note: string | null
}

export interface ConfigVersionDetail extends ConfigVersionItem {
  payload: unknown
}

export interface ConfigValidationResult {
  ok: boolean
  errors: string[]
}


export type ReportStatus = 'pending' | 'processing' | 'resolved' | 'rejected'
export type ReportTargetType = 'user' | 'word' | 'match' | 'other'
export type SupportPriority = 'low' | 'normal' | 'high'
export type TicketStatus = 'open' | 'processing' | 'waiting_user' | 'closed'
export type TicketCategory = 'recharge' | 'bug' | 'ban_appeal' | 'suggestion' | 'other'

export interface AdminReportItem {
  id: number
  reporterId: number
  reporterName: string | null
  targetType: ReportTargetType
  targetId: string
  reason: string
  status: ReportStatus
  priority: SupportPriority
  assigneeId: number | null
  assigneeName: string | null
  createdAt: string
  resolvedAt: string | null
}

export interface AdminReportDetail extends AdminReportItem {
  detail: string | null
  evidence: Record<string, unknown> | null
  resolutionNote: string | null
  resolvedBy: number | null
  resolvedByName: string | null
}

export interface AdminTicketItem {
  id: number
  userId: number
  userName: string | null
  subject: string
  category: TicketCategory
  status: TicketStatus
  priority: SupportPriority
  assigneeId: number | null
  assigneeName: string | null
  lastMessage: string | null
  messageCount: number
  createdAt: string
  updatedAt: string
  closedAt: string | null
}

export interface AdminTicketMessage {
  id: number
  senderType: 'user' | 'admin' | 'system'
  senderName: string | null
  content: string
  internal: boolean
  attachments: unknown[]
  createdAt: string
}

export interface AdminTicketDetail extends AdminTicketItem {
  userPhoneMasked: string | null
  messages: AdminTicketMessage[]
}


export interface AdminPlayerItem {
  id: number
  nickname: string | null
  phoneMasked: string | null
  level: number
  rankTier: number
  rankScore: number
  coins: number
  diamonds: number
  stamina: number
  restricted: boolean
  createdAt: string
}

export interface AdminPlayerRestriction {
  id: number
  type: 'ban' | 'login_block' | 'mute'
  reason: string
  status: 'active' | 'revoked'
  startsAt: string
  endsAt: string | null
  createdAt: string
  createdByName: string | null
  revokedAt: string | null
  revokedByName: string | null
}

export interface AdminPlayerNote {
  id: number
  content: string
  createdAt: string
  adminName: string | null
}

export interface AdminPlayerDetail extends AdminPlayerItem {
  chapterCurrent: number
  exp: number
  authPlatforms: string[]
  collectedWords: number
  levelsCleared: number
  recentMatches: Array<{
    id: string
    mode: string
    status: string
    score: number
    rank: number
    maxCombo: number
    startedAt: string
    endedAt: string | null
  }>
  recentDaily: Array<{
    date: string
    score: number
    maxCombo: number
    foundCount: number
  }>
  restrictions: AdminPlayerRestriction[]
  notes: AdminPlayerNote[]
}


export type LedgerCurrency = 'coins' | 'diamonds' | 'stamina'

export interface LedgerItem {
  id: number
  userId: number
  nickname: string | null
  currency: LedgerCurrency
  delta: number
  balanceBefore: number
  balanceAfter: number
  source: string
  reason: string
  referenceType: string | null
  referenceId: string | null
  operatorId: number | null
  operatorName: string | null
  idempotencyKey: string | null
  status: 'applied' | 'pending_approval' | 'rejected'
  approvedBy: number | null
  approvedByName: string | null
  approvedAt: string | null
  createdAt: string
}

export interface MailReward {
  coins?: number
  diamonds?: number
  stamina?: number
}

export interface AdminMailItem {
  id: number
  title: string
  body?: string
  status: 'draft' | 'scheduled' | 'sent' | 'cancelled'
  audience: { type: 'all' } | { type: 'user'; userId: number }
  reward: MailReward | null
  scheduledAt: string | null
  expiresAt: string | null
  createdBy: number | null
  createdByName: string | null
  deliveryCount: number
  readCount: number
  claimedCount: number
  createdAt: string
  updatedAt: string
}

export interface AdminMailDetail extends AdminMailItem {
  body: string
}

export interface AdminAnnouncementItem {
  id: number
  title: string
  body: string
  platforms: string[]
  startAt: string
  endAt: string | null
  status: 'draft' | 'published' | 'archived'
  createdByName: string | null
  createdAt: string
  updatedAt: string
}
