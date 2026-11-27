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
  invalidPassword: () =>
    new AdminException(
      HttpStatus.BAD_REQUEST,
      'INVALID_PASSWORD',
      '原密码不正确',
    ),
}
