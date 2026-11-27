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
import { adminErrors } from './admin-exception'
import { isAdminRole, permissionsForRole } from './admin-permissions'
import type { AdminJwtPayload, AdminPrincipal } from './admin-principal'

interface RequestWithHeaders {
  headers?: Record<string, string | string[] | undefined>
  admin?: AdminPrincipal
}

/**
 * 管理端 JWT Guard（技术设计 §5.2）。
 * 与玩家 JwtAuthGuard 完全隔离：独立 secret、type=admin、每次校验禁用状态与 tokenVersion。
 */
@Injectable()
export class AdminJwtGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    @InjectRepository(AdminUserEntity)
    private readonly adminRepo: Repository<AdminUserEntity>,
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

    request.admin = {
      id: Number(admin.id),
      username: admin.username,
      displayName: admin.displayName,
      role: admin.role,
      permissions: permissionsForRole(admin.role),
    }
    return true
  }
}
