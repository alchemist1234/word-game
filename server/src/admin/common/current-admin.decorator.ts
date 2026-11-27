import { createParamDecorator, ExecutionContext } from '@nestjs/common'
import type { AdminPrincipal } from './admin-principal'

interface RequestWithAdmin {
  admin?: AdminPrincipal
}

/** 从 AdminJwtGuard 注入的 req.admin 取当前管理员 */
export const CurrentAdmin = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AdminPrincipal => {
    const request = context.switchToHttp().getRequest<RequestWithAdmin>()
    if (!request.admin) {
      throw new Error('CurrentAdmin 只能在 AdminJwtGuard 之后使用')
    }
    return request.admin
  },
)
