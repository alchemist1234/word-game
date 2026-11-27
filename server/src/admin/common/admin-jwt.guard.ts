import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common'
import { JwtService } from '@nestjs/jwt'
import { InjectRepository } from '@nestjs/typeorm'
import { Repository } from 'typeorm'
import { AdminUserEntity } from '../user/admin-user.entity'
import { AdminRoleService } from '../role/admin-role.service'
import { AdminMfaService } from '../mfa/admin-mfa.service'
import { adminErrors } from './admin-exception'
import { isAdminRole } from './admin-permissions'
import type { AdminJwtPayload, AdminPrincipal } from './admin-principal'

interface RequestWithHeaders {
  headers?: Record<string, string | string[] | undefined>
  admin?: AdminPrincipal
}

/**
 * 管理端 JWT Guard（技术设计 §5.2 / §14.2）。
 * 独立 secret、type=admin、每次校验禁用状态与 tokenVersion；
 * 权限来自 RBAC 快照，表不可用时回退 legacy 角色映射。
 */
@Injectable()
export class AdminJwtGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    @InjectRepository(AdminUserEntity)
    private readonly adminRepo: Repository<AdminUserEntity>,
    private readonly roleService: AdminRoleService,
    private readonly mfaService: AdminMfaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<RequestWithHeaders>()
    const header = request.headers?.authorization
    const raw = Array.isArray(header) ? header[0] : header
    if (typeof raw !== 'string' || !raw.startsWith('Bearer ')) {
      throw adminErrors.unauthorized('未提供管理端 token')
    }

    let payload: AdminJwtPayload
    try {
      payload = this.jwtService.verify<AdminJwtPayload>(raw.slice(7))
    } catch {
      throw adminErrors.unauthorized('token 无效或已过期')
    }
    if (payload.type !== 'admin') {
      throw adminErrors.unauthorized('token 类型不正确')
    }
    const adminId = Number(payload.sub)
    if (!Number.isInteger(adminId) || adminId <= 0) {
      throw adminErrors.unauthorized('token 内容不合法')
    }

    const admin = await this.adminRepo.findOne({ where: { id: adminId } })
    if (!admin) throw adminErrors.unauthorized('管理员不存在')
    if (admin.status !== 'active') {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: '账号已被禁用，请重新登录',
        statusCode: 401,
      })
    }
    if (payload.ver !== admin.tokenVersion) {
      throw adminErrors.unauthorized('登录状态已失效，请重新登录')
    }
    if (!isAdminRole(admin.role)) {
      throw adminErrors.unauthorized('账号角色异常')
    }

    const roleCode = admin.role
    const mfaEnabled = await this.mfaService.isEnabled(adminId)
    request.admin = {
      id: adminId,
      username: admin.username,
      displayName: admin.displayName,
      role: roleCode,
      roleCodes: this.roleService.roleCodesForAdmin(adminId),
      permissions: this.roleService.permissionsForAdmin(adminId, roleCode),
      mfaEnabled,
    }
    return true
  }
}
