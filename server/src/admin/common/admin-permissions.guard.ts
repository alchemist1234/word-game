import {
  CanActivate,
  ExecutionContext,
  Injectable,
  SetMetadata,
} from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { HttpStatus } from '@nestjs/common'
import type { AdminPermission, AdminPrincipal } from './admin-principal'
import { hasPermission } from './admin-permissions'
import { AdminException, adminErrors } from './admin-exception'
import { MFA_REQUIRED_ROLES } from './admin-principal'
import { config } from '../../common/config'

export const PERMISSION_KEY = 'admin:permission'

/** 声明接口所需权限点；RBAC 表替换时无需改 Controller */
export const RequirePermission = (
  ...permissions: AdminPermission[]
): MethodDecorator & ClassDecorator =>
  SetMetadata(PERMISSION_KEY, permissions)

interface RequestWithAdmin {
  admin?: AdminPrincipal
}

@Injectable()
export class AdminPermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<RequestWithAdmin>()
    const principal = request.admin
    if (!principal) {
      throw adminErrors.forbidden()
    }

    // 强制 MFA：super_admin 等在开启策略后必须完成绑定（auth/mfa 接口不走本 Guard）
    const roles = principal.roleCodes.length > 0 ? principal.roleCodes : [principal.role]
    if (
      config.admin.mfa.enforced &&
      roles.some((role) => MFA_REQUIRED_ROLES.includes(role)) &&
      !principal.mfaEnabled
    ) {
      throw adminErrors.mfaRequired()
    }

    const required = this.reflector.getAllAndOverride<AdminPermission[]>(
      PERMISSION_KEY,
      [context.getHandler(), context.getClass()],
    )
    if (!required || required.length === 0) return true

    const allowed = required.every((permission) =>
      hasPermission(principal.permissions, permission),
    )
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
