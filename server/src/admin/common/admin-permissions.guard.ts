import {
  CanActivate,
  ExecutionContext,
  Injectable,
  SetMetadata,
} from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import type { AdminPermission } from './admin-principal'
import { hasPermission } from './admin-permissions'
import { AdminException } from './admin-exception'
import { HttpStatus } from '@nestjs/common'

export const PERMISSION_KEY = 'admin:permission'

/** 声明接口所需权限点；P1 换成 RBAC 表时无需改 Controller */
export const RequirePermission = (
  ...permissions: AdminPermission[]
): MethodDecorator & ClassDecorator =>
  SetMetadata(PERMISSION_KEY, permissions)

interface RequestWithAdmin {
  admin?: { permissions: string[] }
}

@Injectable()
export class AdminPermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<AdminPermission[]>(
      PERMISSION_KEY,
      [context.getHandler(), context.getClass()],
    )
    if (!required || required.length === 0) return true
    const request = context.switchToHttp().getRequest<RequestWithAdmin>()
    const granted = request.admin?.permissions ?? []
    const allowed = required.every((permission) => hasPermission(granted, permission))
    if (!allowed) {
      throw new AdminException(
        HttpStatus.FORBIDDEN,
        'FORBIDDEN',
        '当前账号无此操作权限',
      )
    }
    return true
  }
}
