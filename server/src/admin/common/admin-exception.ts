import { HttpException, HttpStatus } from '@nestjs/common'

/**
 * 管理端统一业务异常：响应体固定为 { code, message, statusCode }
 * 由 AdminExceptionFilter 兜底成统一格式。
 */
export class AdminException extends HttpException {
  readonly code: string

  constructor(status: HttpStatus, code: string, message: string) {
    super({ code, message, statusCode: status }, status)
    this.code = code
  }
}

export const adminErrors = {
  invalidInput: (message: string) =>
    new AdminException(HttpStatus.BAD_REQUEST, 'VALIDATION_FAILED', message),
  invalidCredentials: () =>
    new AdminException(
      HttpStatus.UNAUTHORIZED,
      'INVALID_CREDENTIALS',
      '用户名或密码错误',
    ),
  adminDisabled: () =>
    new AdminException(
      HttpStatus.FORBIDDEN,
      'ADMIN_DISABLED',
      '账号已被禁用，请联系超级管理员',
    ),
  unauthorized: (message = '登录状态已失效，请重新登录') =>
    new AdminException(HttpStatus.UNAUTHORIZED, 'UNAUTHORIZED', message),
  forbidden: () =>
    new AdminException(HttpStatus.FORBIDDEN, 'FORBIDDEN', '当前账号无此操作权限'),
  rateLimited: (message = '请求过于频繁，请稍后再试') =>
    new AdminException(HttpStatus.TOO_MANY_REQUESTS, 'RATE_LIMITED', message),
  adminUserExists: () =>
    new AdminException(HttpStatus.CONFLICT, 'ADMIN_USER_EXISTS', '登录名已存在'),
  adminUserNotFound: () =>
    new AdminException(HttpStatus.NOT_FOUND, 'ADMIN_USER_NOT_FOUND', '管理员不存在'),
  lastSuperAdmin: () =>
    new AdminException(
      HttpStatus.CONFLICT,
      'LAST_SUPER_ADMIN',
      '不能禁用或降级最后一个启用中的超级管理员',
    ),
  wordApplyNotFound: (word: string) =>
    new AdminException(
      HttpStatus.NOT_FOUND,
      'WORD_APPLY_NOT_FOUND',
      `未找到「${word}」的收录申请`,
    ),
  wordApplyStateConflict: () =>
    new AdminException(
      HttpStatus.CONFLICT,
      'WORD_APPLY_STATE_CONFLICT',
      '当前申请状态不允许此操作',
    ),
  wordApplyAlreadyApproved: () =>
    new AdminException(
      HttpStatus.CONFLICT,
      'WORD_APPLY_ALREADY_APPROVED',
      '该词已审核通过，不能再驳回',
    ),
  wordApplyAlreadyRejected: () =>
    new AdminException(
      HttpStatus.CONFLICT,
      'WORD_APPLY_ALREADY_REJECTED',
      '该词已被驳回，不能再通过',
    ),
  sensitiveWordExists: () =>
    new AdminException(
      HttpStatus.CONFLICT,
      'SENSITIVE_WORD_EXISTS',
      '该敏感词已存在',
    ),
  sensitiveWordNotFound: () =>
    new AdminException(
      HttpStatus.NOT_FOUND,
      'SENSITIVE_WORD_NOT_FOUND',
      '敏感词不存在',
    ),
  dictionaryNotFound: (word: string) =>
    new AdminException(
      HttpStatus.NOT_FOUND,
      'DICTIONARY_NOT_FOUND',
      `词库中不存在「${word}」`,
    ),
  mfaRequired: () =>
    new AdminException(
      HttpStatus.FORBIDDEN,
      'MFA_REQUIRED',
      '该账号必须先开启二次验证才能继续操作',
    ),
  mfaAlreadyEnabled: () =>
    new AdminException(
      HttpStatus.CONFLICT,
      'MFA_ALREADY_ENABLED',
      '二次验证已开启，请先关闭后再重新绑定',
    ),
  mfaNotSetup: () =>
    new AdminException(
      HttpStatus.BAD_REQUEST,
      'MFA_NOT_SETUP',
      '请先获取二次验证密钥',
    ),
  mfaNotEnabled: () =>
    new AdminException(
      HttpStatus.BAD_REQUEST,
      'MFA_NOT_ENABLED',
      '当前账号未开启二次验证',
    ),
  invalidMfaCode: () =>
    new AdminException(
      HttpStatus.BAD_REQUEST,
      'INVALID_MFA_CODE',
      '验证码或恢复码不正确',
    ),
  invalidMfaTicket: () =>
    new AdminException(
      HttpStatus.UNAUTHORIZED,
      'INVALID_MFA_TICKET',
      '验证会话已过期，请重新登录',
    ),
  mfaSecretInvalid: () =>
    new AdminException(
      HttpStatus.CONFLICT,
      'MFA_CONFIG_INVALID',
      '二次验证配置异常，请联系超级管理员重置',
    ),
  mailNotFound: () =>
    new AdminException(HttpStatus.NOT_FOUND, 'MAIL_NOT_FOUND', '邮件不存在'),
  mailNotEditable: () =>
    new AdminException(
      HttpStatus.CONFLICT,
      'MAIL_NOT_EDITABLE',
      '只有草稿/定时邮件可以编辑或取消',
    ),
  announcementNotFound: () =>
    new AdminException(
      HttpStatus.NOT_FOUND,
      'ANNOUNCEMENT_NOT_FOUND',
      '公告不存在',
    ),
  announcementNotEditable: () =>
    new AdminException(
      HttpStatus.CONFLICT,
      'ANNOUNCEMENT_NOT_EDITABLE',
      '只有草稿公告可以编辑',
    ),
  economyLedgerNotFound: () =>
    new AdminException(
      HttpStatus.NOT_FOUND,
      'ECONOMY_LEDGER_NOT_FOUND',
      '流水记录不存在',
    ),
  economyAdjustmentNotPending: () =>
    new AdminException(
      HttpStatus.CONFLICT,
      'ECONOMY_ADJUSTMENT_NOT_PENDING',
      '该调整不在待复核状态',
    ),
  economySelfApproval: () =>
    new AdminException(
      HttpStatus.CONFLICT,
      'ECONOMY_SELF_APPROVAL',
      '不能复核自己发起的调整',
    ),
  playerNotFound: () =>
    new AdminException(HttpStatus.NOT_FOUND, 'USER_NOT_FOUND', '玩家不存在'),
  restrictionNotFound: () =>
    new AdminException(
      HttpStatus.NOT_FOUND,
      'USER_RESTRICTION_NOT_FOUND',
      '限制记录不存在',
    ),
  restrictionNotActive: () =>
    new AdminException(
      HttpStatus.CONFLICT,
      'USER_RESTRICTION_NOT_ACTIVE',
      '该限制已解除或已过期',
    ),
  reportNotFound: () =>
    new AdminException(HttpStatus.NOT_FOUND, 'REPORT_NOT_FOUND', '举报不存在'),
  reportStateConflict: () =>
    new AdminException(
      HttpStatus.CONFLICT,
      'REPORT_STATE_CONFLICT',
      '当前举报状态不允许此操作',
    ),
  reportAlreadyAssigned: () =>
    new AdminException(
      HttpStatus.CONFLICT,
      'REPORT_ALREADY_ASSIGNED',
      '该举报已被其他管理员接手',
    ),
  ticketNotFound: () =>
    new AdminException(HttpStatus.NOT_FOUND, 'TICKET_NOT_FOUND', '工单不存在'),
  ticketClosed: () =>
    new AdminException(
      HttpStatus.CONFLICT,
      'TICKET_CLOSED',
      '工单已关闭，无法继续操作',
    ),
  ticketStateConflict: () =>
    new AdminException(
      HttpStatus.CONFLICT,
      'TICKET_STATE_CONFLICT',
      '工单状态不允许此变更（关闭后只能重新打开）',
    ),
  ticketAlreadyAssigned: () =>
    new AdminException(
      HttpStatus.CONFLICT,
      'TICKET_ALREADY_ASSIGNED',
      '该工单已被其他管理员接手',
    ),
  configNamespaceNotFound: (namespace: string) =>
    new AdminException(
      HttpStatus.NOT_FOUND,
      'CONFIG_NAMESPACE_NOT_FOUND',
      `未知配置命名空间：${namespace}`,
    ),
  configVersionNotFound: (namespace: string, version: number) =>
    new AdminException(
      HttpStatus.NOT_FOUND,
      'CONFIG_VERSION_NOT_FOUND',
      `配置 ${namespace}@${version} 不存在`,
    ),
  configVersionNotEditable: () =>
    new AdminException(
      HttpStatus.CONFLICT,
      'CONFIG_VERSION_NOT_EDITABLE',
      '只有草稿版本可以编辑或丢弃',
    ),
  configVersionNotPublishable: () =>
    new AdminException(
      HttpStatus.CONFLICT,
      'CONFIG_VERSION_NOT_PUBLISHABLE',
      '只有草稿版本可以发布',
    ),
  configVersionNotRollbackable: () =>
    new AdminException(
      HttpStatus.CONFLICT,
      'CONFIG_VERSION_NOT_ROLLBACKABLE',
      '只能回滚到曾经发布过的历史版本',
    ),
  configInvalid: (message: string) =>
    new AdminException(
      HttpStatus.BAD_REQUEST,
      'CONFIG_INVALID',
      `配置校验未通过：${message}`,
    ),
  invalidPassword: () =>
    new AdminException(
      HttpStatus.BAD_REQUEST,
      'INVALID_PASSWORD',
      '原密码不正确',
    ),
}
