import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common'
import { AdminException } from './admin-exception'

interface JsonResponse {
  status(code: number): { json(body: unknown): void }
}

interface ExceptionBody {
  code: string
  message: string
  statusCode: number
}

function defaultCode(status: number): string {
  if (status === HttpStatus.UNAUTHORIZED) return 'UNAUTHORIZED'
  if (status === HttpStatus.FORBIDDEN) return 'FORBIDDEN'
  if (status === HttpStatus.NOT_FOUND) return 'NOT_FOUND'
  if (status === HttpStatus.TOO_MANY_REQUESTS) return 'RATE_LIMITED'
  if (status === HttpStatus.CONFLICT) return 'CONFLICT'
  if (status >= 500) return 'INTERNAL_ERROR'
  return 'BAD_REQUEST'
}

function extractMessage(raw: unknown): string {
  if (typeof raw === 'string') return raw
  if (raw && typeof raw === 'object') {
    const record = raw as Record<string, unknown>
    const message = record.message
    if (Array.isArray(message)) {
      return message.filter((item): item is string => typeof item === 'string').join('；')
    }
    if (typeof message === 'string' && message.length > 0) return message
  }
  return '请求参数不合法'
}

/**
 * 管理端异常出口：所有 /api/admin/* 响应统一为 { code, message, statusCode }。
 * 500 只返回通用文案，详细堆栈仅进日志。
 */
@Catch()
export class AdminExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(AdminExceptionFilter.name)

  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<JsonResponse>()
    const body = this.toBody(exception)
    if (body.statusCode >= 500) {
      this.logger.error(
        exception instanceof Error ? exception.message : 'unknown admin error',
        exception instanceof Error ? exception.stack : undefined,
      )
    }
    response.status(body.statusCode).json(body)
  }

  private toBody(exception: unknown): ExceptionBody {
    if (exception instanceof AdminException) {
      return {
        code: exception.code,
        message: extractMessage(exception.getResponse()),
        statusCode: exception.getStatus(),
      }
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus()
      if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
        return {
          code: 'INTERNAL_ERROR',
          message: '服务端开小差了，请稍后再试',
          statusCode: status,
        }
      }
      const raw = exception.getResponse()
      const record =
        raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null
      const code =
        record && typeof record.code === 'string'
          ? record.code
          : defaultCode(status)
      return { code, message: extractMessage(raw), statusCode: status }
    }
    return {
      code: 'INTERNAL_ERROR',
      message: '服务端开小差了，请稍后再试',
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
    }
  }
}
