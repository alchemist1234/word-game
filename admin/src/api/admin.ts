import { buildQuery, http } from './client'
import type {
  AdminLoginResult,
  AdminAnnouncementItem,
  AdminMailDetail,
  AdminMailItem,
  AdminPlayerDetail,
  AdminPlayerItem,
  AdminReportDetail,
  AdminReportItem,
  AdminTicketDetail,
  AdminTicketItem,
  ConfigNamespace,
  ConfigNamespaceSummary,
  ConfigValidationResult,
  ConfigVersionDetail,
  ConfigVersionItem,
  AdminPrincipal,
  AdminUserItem,
  AuditLogItem,
  DashboardSummary,
  DashboardTrends,
  DictionaryItem,
  LedgerItem,
  LoginResponse,
  MfaSetup,
  MfaStatus,
  PageResult,
  RefreshResult,
  SensitiveWordItem,
  WordApplyDetail,
  WordApplyGroupItem,
  WordApplyReviewResult,
} from '@/types/api'

/** 认证 */
export interface MfaVerifyPayload {
  mfaTicket: string
  code: string
}

export const authApi = {
  login(username: string, password: string): Promise<AdminLoginResult> {
    return http.post<AdminLoginResult>('/auth/login', { username, password })
  },
  verifyMfa(payload: MfaVerifyPayload): Promise<LoginResponse> {
    return http.post<LoginResponse>('/auth/mfa/verify', payload)
  },
  me(): Promise<AdminPrincipal> {
    return http.get<AdminPrincipal>('/auth/me')
  },
  changePassword(
    oldPassword: string,
    newPassword: string,
  ): Promise<{ ok: true; reloginRequired: true }> {
    return http.post<{ ok: true; reloginRequired: true }>('/auth/change-password', {
      oldPassword,
      newPassword,
    })
  },
  logout(): Promise<{ ok: boolean }> {
    return http.post<{ ok: boolean }>('/auth/logout')
  },
}

export const mfaApi = {
  status(): Promise<MfaStatus> {
    return http.get<MfaStatus>('/auth/mfa')
  },
  setup(): Promise<MfaSetup> {
    return http.post<MfaSetup>('/auth/mfa/setup')
  },
  enable(password: string, code: string): Promise<MfaStatus> {
    return http.post<MfaStatus>('/auth/mfa/enable', { password, code })
  },
  disable(password: string, code: string): Promise<{ ok: boolean }> {
    return http.post<{ ok: boolean }>('/auth/mfa/disable', { password, code })
  },
  regenerateRecoveryCodes(password: string): Promise<{ recoveryCodes: string[] }> {
    return http.post<{ recoveryCodes: string[] }>('/auth/mfa/recovery-codes', {
      password,
    })
  },
}

export interface WordApplyQuery {
  status?: string
  q?: string
  dateFrom?: string
  dateTo?: string
  page?: number
  pageSize?: number
}

export const wordApplyApi = {
  list(query: WordApplyQuery): Promise<PageResult<WordApplyGroupItem>> {
    return http.get<PageResult<WordApplyGroupItem>>(`/word-applies${buildQuery(query)}`)
  },
  detail(word: string): Promise<WordApplyDetail> {
    return http.get<WordApplyDetail>(`/word-applies/${encodeURIComponent(word)}`)
  },
  approve(word: string, note?: string): Promise<WordApplyReviewResult> {
    return http.post<WordApplyReviewResult>(
      `/word-applies/${encodeURIComponent(word)}/approve`,
      note ? { note } : {},
    )
  },
  reject(word: string, note: string): Promise<WordApplyReviewResult> {
    return http.post<WordApplyReviewResult>(
      `/word-applies/${encodeURIComponent(word)}/reject`,
      { note },
    )
  },
}

export interface DictionaryQuery {
  q?: string
  rarity?: string
  tag?: string
  page?: number
  pageSize?: number
}

export const dictionaryApi = {
  list(query: DictionaryQuery): Promise<PageResult<DictionaryItem>> {
    return http.get<PageResult<DictionaryItem>>(`/dictionary${buildQuery(query)}`)
  },
  detail(word: string): Promise<DictionaryItem> {
    return http.get<DictionaryItem>(`/dictionary/${encodeURIComponent(word)}`)
  },
  refresh(): Promise<RefreshResult> {
    return http.post<RefreshResult>('/dictionary/refresh')
  },
}

export interface SensitiveWordQuery {
  q?: string
  enabled?: boolean
  page?: number
  pageSize?: number
}

export interface SensitiveWordPayload {
  word?: string
  category?: string
  note?: string
  enabled?: boolean
}

export const sensitiveWordApi = {
  list(query: SensitiveWordQuery): Promise<PageResult<SensitiveWordItem>> {
    return http.get<PageResult<SensitiveWordItem>>(`/sensitive-words${buildQuery(query)}`)
  },
  create(payload: Required<Pick<SensitiveWordPayload, 'word' | 'category'>> & SensitiveWordPayload): Promise<SensitiveWordItem> {
    return http.post<SensitiveWordItem>('/sensitive-words', payload)
  },
  update(id: number, payload: SensitiveWordPayload): Promise<SensitiveWordItem> {
    return http.patch<SensitiveWordItem>(`/sensitive-words/${id}`, payload)
  },
  remove(id: number): Promise<{ ok: boolean }> {
    return http.delete<{ ok: boolean }>(`/sensitive-words/${id}`)
  },
  refresh(): Promise<RefreshResult> {
    return http.post<RefreshResult>('/sensitive-words/refresh')
  },
}

export interface AdminUserQuery {
  q?: string
  role?: string
  status?: string
  page?: number
  pageSize?: number
}

export interface CreateAdminUserPayload {
  username: string
  password: string
  role: string
  displayName: string
}

export const adminUserApi = {
  list(query: AdminUserQuery): Promise<PageResult<AdminUserItem>> {
    return http.get<PageResult<AdminUserItem>>(`/admins${buildQuery(query)}`)
  },
  create(payload: CreateAdminUserPayload): Promise<AdminUserItem> {
    return http.post<AdminUserItem>('/admins', payload)
  },
  update(id: number, payload: { displayName?: string; role?: string }): Promise<AdminUserItem> {
    return http.patch<AdminUserItem>(`/admins/${id}`, payload)
  },
  disable(id: number): Promise<AdminUserItem> {
    return http.post<AdminUserItem>(`/admins/${id}/disable`)
  },
  enable(id: number): Promise<AdminUserItem> {
    return http.post<AdminUserItem>(`/admins/${id}/enable`)
  },
  resetPassword(id: number, newPassword: string): Promise<{ ok: boolean }> {
    return http.post<{ ok: boolean }>(`/admins/${id}/reset-password`, { newPassword })
  },
}

export interface AuditLogQuery {
  adminId?: number
  action?: string
  targetType?: string
  targetId?: string
  dateFrom?: string
  dateTo?: string
  page?: number
  pageSize?: number
}

export const auditApi = {
  list(query: AuditLogQuery): Promise<PageResult<AuditLogItem>> {
    return http.get<PageResult<AuditLogItem>>(`/audit-logs${buildQuery(query)}`)
  },
}

export interface PlayerQuery {
  q?: string
  status?: string
  page?: number
  pageSize?: number
}

export interface CreateRestrictionPayload {
  type: 'ban' | 'login_block'
  reason: string
  durationHours?: number
}

export const playerUserApi = {
  list(query: PlayerQuery): Promise<PageResult<AdminPlayerItem>> {
    return http.get<PageResult<AdminPlayerItem>>(`/users${buildQuery(query)}`)
  },
  detail(id: number): Promise<AdminPlayerDetail> {
    return http.get<AdminPlayerDetail>(`/users/${id}`)
  },
  restrict(id: number, payload: CreateRestrictionPayload): Promise<AdminPlayerDetail> {
    return http.post<AdminPlayerDetail>(`/users/${id}/restrictions`, payload)
  },
  revokeRestriction(
    id: number,
    restrictionId: number,
    reason?: string,
  ): Promise<AdminPlayerDetail> {
    return http.post<AdminPlayerDetail>(
      `/users/${id}/restrictions/${restrictionId}/revoke`,
      reason ? { reason } : {},
    )
  },
  rename(id: number, nickname: string): Promise<AdminPlayerDetail> {
    return http.patch<AdminPlayerDetail>(`/users/${id}/nickname`, { nickname })
  },
  forceLogout(id: number): Promise<AdminPlayerDetail> {
    return http.post<AdminPlayerDetail>(`/users/${id}/force-logout`)
  },
  addNote(id: number, content: string): Promise<AdminPlayerDetail> {
    return http.post<AdminPlayerDetail>(`/users/${id}/notes`, { content })
  },
}

export interface AdjustmentPayload {
  currency: 'coins' | 'diamonds' | 'stamina'
  delta: number
  reason: string
  idempotencyKey?: string
}

export const economyApi = {
  userLedger(
    userId: number,
    query: { currency?: string; page?: number; pageSize?: number },
  ): Promise<PageResult<LedgerItem>> {
    return http.get<PageResult<LedgerItem>>(
      `/users/${userId}/economy-ledger${buildQuery(query)}`,
    )
  },
  adjust(userId: number, payload: AdjustmentPayload): Promise<LedgerItem> {
    return http.post<LedgerItem>(`/users/${userId}/economy-adjustments`, payload)
  },
  pending(query: { page?: number; pageSize?: number }): Promise<PageResult<LedgerItem>> {
    return http.get<PageResult<LedgerItem>>(`/economy/pending${buildQuery(query)}`)
  },
  approve(id: number): Promise<LedgerItem> {
    return http.post<LedgerItem>(`/economy/pending/${id}/approve`)
  },
  reject(id: number, note?: string): Promise<LedgerItem> {
    return http.post<LedgerItem>(`/economy/pending/${id}/reject`, note ? { note } : {})
  },
}

export interface MailPayload {
  title?: string
  body?: string
  audienceType?: 'all' | 'user'
  userId?: number
  reward?: { coins?: number; diamonds?: number; stamina?: number }
  scheduledAt?: string
  expiresAt?: string
}

export const mailApi = {
  list(query: { status?: string; q?: string; page?: number; pageSize?: number }): Promise<PageResult<AdminMailItem>> {
    return http.get<PageResult<AdminMailItem>>(`/mail${buildQuery(query)}`)
  },
  detail(id: number): Promise<AdminMailDetail> {
    return http.get<AdminMailDetail>(`/mail/${id}`)
  },
  create(payload: MailPayload & { title: string; body: string }): Promise<AdminMailDetail> {
    return http.post<AdminMailDetail>('/mail', payload)
  },
  update(id: number, payload: MailPayload): Promise<AdminMailDetail> {
    return http.patch<AdminMailDetail>(`/mail/${id}`, payload)
  },
  send(id: number): Promise<AdminMailDetail> {
    return http.post<AdminMailDetail>(`/mail/${id}/send`)
  },
  cancel(id: number): Promise<AdminMailDetail> {
    return http.post<AdminMailDetail>(`/mail/${id}/cancel`)
  },
}

export interface AnnouncementPayload {
  title?: string
  body?: string
  platforms?: string[]
  startAt?: string
  endAt?: string
}

export const announcementApi = {
  list(query: { status?: string; page?: number; pageSize?: number }): Promise<PageResult<AdminAnnouncementItem>> {
    return http.get<PageResult<AdminAnnouncementItem>>(`/announcements${buildQuery(query)}`)
  },
  create(payload: AnnouncementPayload & { title: string; body: string }): Promise<AdminAnnouncementItem> {
    return http.post<AdminAnnouncementItem>('/announcements', payload)
  },
  update(id: number, payload: AnnouncementPayload): Promise<AdminAnnouncementItem> {
    return http.patch<AdminAnnouncementItem>(`/announcements/${id}`, payload)
  },
  publish(id: number): Promise<AdminAnnouncementItem> {
    return http.post<AdminAnnouncementItem>(`/announcements/${id}/publish`)
  },
  archive(id: number): Promise<AdminAnnouncementItem> {
    return http.post<AdminAnnouncementItem>(`/announcements/${id}/archive`)
  },
}

export interface ReportQuery {
  status?: string
  targetType?: string
  priority?: string
  q?: string
  page?: number
  pageSize?: number
}

export const reportApi = {
  list(query: ReportQuery): Promise<PageResult<AdminReportItem>> {
    return http.get<PageResult<AdminReportItem>>(`/reports${buildQuery(query)}`)
  },
  detail(id: number): Promise<AdminReportDetail> {
    return http.get<AdminReportDetail>(`/reports/${id}`)
  },
  take(id: number): Promise<AdminReportDetail> {
    return http.post<AdminReportDetail>(`/reports/${id}/take`)
  },
  resolve(
    id: number,
    status: 'resolved' | 'rejected',
    note?: string,
  ): Promise<AdminReportDetail> {
    return http.post<AdminReportDetail>(`/reports/${id}/resolve`, { status, note })
  },
}

export interface TicketQuery {
  status?: string
  category?: string
  priority?: string
  q?: string
  page?: number
  pageSize?: number
}

export const supportTicketApi = {
  list(query: TicketQuery): Promise<PageResult<AdminTicketItem>> {
    return http.get<PageResult<AdminTicketItem>>(
      `/support/tickets${buildQuery(query)}`,
    )
  },
  detail(id: number): Promise<AdminTicketDetail> {
    return http.get<AdminTicketDetail>(`/support/tickets/${id}`)
  },
  take(id: number): Promise<AdminTicketDetail> {
    return http.post<AdminTicketDetail>(`/support/tickets/${id}/take`)
  },
  reply(
    id: number,
    content: string,
    internal: boolean,
  ): Promise<AdminTicketDetail> {
    return http.post<AdminTicketDetail>(`/support/tickets/${id}/messages`, {
      content,
      internal,
    })
  },
  setStatus(id: number, status: string): Promise<AdminTicketDetail> {
    return http.post<AdminTicketDetail>(`/support/tickets/${id}/status`, { status })
  },
}

export const configApi = {
  listNamespaces(): Promise<ConfigNamespaceSummary[]> {
    return http.get<ConfigNamespaceSummary[]>('/configs')
  },
  listVersions(namespace: ConfigNamespace): Promise<ConfigVersionItem[]> {
    return http.get<ConfigVersionItem[]>(`/configs/${namespace}`)
  },
  getVersion(namespace: ConfigNamespace, version: number): Promise<ConfigVersionDetail> {
    return http.get<ConfigVersionDetail>(`/configs/${namespace}/versions/${version}`)
  },
  createDraft(namespace: ConfigNamespace): Promise<ConfigVersionItem> {
    return http.post<ConfigVersionItem>(`/configs/${namespace}/drafts`)
  },
  updateDraft(
    namespace: ConfigNamespace,
    version: number,
    payload: unknown,
    note?: string,
  ): Promise<ConfigVersionItem> {
    return http.patch<ConfigVersionItem>(
      `/configs/${namespace}/versions/${version}`,
      { payload, note },
    )
  },
  validate(namespace: ConfigNamespace, version: number): Promise<ConfigValidationResult> {
    return http.post<ConfigValidationResult>(
      `/configs/${namespace}/versions/${version}/validate`,
    )
  },
  publish(
    namespace: ConfigNamespace,
    version: number,
    note?: string,
  ): Promise<ConfigVersionItem> {
    return http.post<ConfigVersionItem>(
      `/configs/${namespace}/versions/${version}/publish`,
      note ? { note } : {},
    )
  },
  rollback(
    namespace: ConfigNamespace,
    version: number,
    note?: string,
  ): Promise<ConfigVersionItem> {
    return http.post<ConfigVersionItem>(
      `/configs/${namespace}/versions/${version}/rollback`,
      note ? { note } : {},
    )
  },
  archive(namespace: ConfigNamespace, version: number): Promise<ConfigVersionItem> {
    return http.post<ConfigVersionItem>(
      `/configs/${namespace}/versions/${version}/archive`,
    )
  },
}

export const dashboardApi = {
  summary(): Promise<DashboardSummary> {
    return http.get<DashboardSummary>('/dashboard/summary')
  },
  trends(days: number): Promise<DashboardTrends> {
    return http.get<DashboardTrends>(`/dashboard/trends${buildQuery({ days })}`)
  },
}
