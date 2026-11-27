import { Injectable, Logger } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Repository } from 'typeorm'
import { randomBytes } from 'crypto'
import { AdminUserEntity } from '../user/admin-user.entity'
import { AdminPasswordService } from './admin-password.service'
import { AdminTokenService } from './admin-token.service'
import { AdminAuditService } from '../audit/admin-audit.service'
import { AdminLoginLimiter } from '../common/admin-login-limiter'
import { adminErrors, AdminException } from '../common/admin-exception'
import { isAdminRole, permissionsForRole } from '../common/admin-permissions'
import type { AdminPermission, AdminRole } from '../common/admin-principal'
import { config } from '../../common/config'
import { HttpStatus } from '@nestjs/common'
import type { AdminRequestAuditMeta } from '../common/request-meta'

export interface AdminProfileView {
  id: number
  username: string
  displayName: string
  role: AdminRole
  status: string
  permissions: AdminPermission[]
  lastLoginAt: Date | null
  createdAt: Date
}

export interface AdminLoginResult {
  token: string
  admin: AdminProfileView
}

function toProfile(admin: AdminUserEntity): AdminProfileView {
  if (!isAdminRole(admin.role)) {
    throw adminErrors.unauthorized('账号角色异常')
  }
  return {
    id: Number(admin.id),
    username: admin.username,
    displayName: admin.displayName,
    role: admin.role,
    status: admin.status,
    permissions: permissionsForRole(admin.role),
    lastLoginAt: admin.lastLoginAt,
    createdAt: admin.createdAt,
  }
}

@Injectable()
export class AdminAuthService {
  private readonly logger = new Logger(AdminAuthService.name)
  private dummyHash: string | null = null

  constructor(
    @InjectRepository(AdminUserEntity)
    private readonly adminRepo: Repository<AdminUserEntity>,
    private readonly passwordService: AdminPasswordService,
    private readonly tokenService: AdminTokenService,
    private readonly auditService: AdminAuditService,
    private readonly limiter: AdminLoginLimiter,
  ) {}

  async login(
    rawUsername: string,
    password: string,
    meta: AdminRequestAuditMeta,
  ): Promise<AdminLoginResult> {
    const username = rawUsername.trim()
    const { windowSec, maxPerWindow } = config.admin.login

    const ipAllowed = await this.limiter.consumeWindow(
      `admin_login:ip:${meta.ip ?? 'unknown'}`,
      maxPerWindow,
      windowSec,
    )
    const userAllowed = await this.limiter.consumeWindow(
      `admin_login:user:${username}`,
      maxPerWindow,
      windowSec,
    )
    if (!ipAllowed || !userAllowed) {
      throw adminErrors.rateLimited('登录过于频繁，请稍后再试')
    }
    if (await this.limiter.isLocked(username)) {
      throw adminErrors.rateLimited('连续登录失败次数过多，请 15 分钟后再试')
    }

    const admin = await this.adminRepo.findOne({ where: { username } })
    if (!admin) {
      // 保持与真实账号相似的耗时，避免通过响应时间判断账号是否存在
      await this.passwordService.verify(password, await this.getDummyHash())
      await this.recordLoginFailure(username, meta, '账号不存在')
      throw adminErrors.invalidCredentials()
    }
    if (admin.status !== 'active') {
      await this.auditService.log(null, {
        adminId: null,
        actorName: username,
        action: 'auth.login.failed',
        targetType: 'admin_user',
        targetId: String(admin.id),
        note: '账号已禁用',
        ip: meta.ip,
        userAgent: meta.userAgent,
      })
      throw adminErrors.adminDisabled()
    }

    const matched = await this.passwordService.verify(password, admin.passwordHash)
    if (!matched) {
      const locked = await this.limiter.recordFailure(username)
      await this.auditService.log(null, {
        adminId: null,
        actorName: username,
        action: 'auth.login.failed',
        targetType: 'admin_user',
        targetId: String(admin.id),
        note: locked ? '密码错误，账号已锁定' : '密码错误',
        ip: meta.ip,
        userAgent: meta.userAgent,
      })
      throw adminErrors.invalidCredentials()
    }

    await this.limiter.clear(username)
    const lastLoginAt = new Date()
    await this.adminRepo.update(admin.id, { lastLoginAt })
    admin.lastLoginAt = lastLoginAt

    if (!isAdminRole(admin.role)) {
      throw adminErrors.unauthorized('账号角色异常')
    }
    const token = this.tokenService.sign({
      id: Number(admin.id),
      role: admin.role,
      tokenVersion: admin.tokenVersion,
    })
    await this.auditService.log(null, {
      adminId: Number(admin.id),
      actorName: admin.username,
      action: 'auth.login.success',
      targetType: 'admin_user',
      targetId: String(admin.id),
      ip: meta.ip,
      userAgent: meta.userAgent,
    })
    return { token, admin: toProfile(admin) }
  }

  async me(adminId: number): Promise<AdminProfileView> {
    const admin = await this.adminRepo.findOne({ where: { id: adminId } })
    if (!admin || admin.status !== 'active') {
      throw adminErrors.unauthorized()
    }
    return toProfile(admin)
  }

  async changePassword(
    adminId: number,
    oldPassword: string,
    newPassword: string,
    meta: AdminRequestAuditMeta,
  ): Promise<{ ok: true; reloginRequired: true }> {
    const admin = await this.adminRepo.findOne({ where: { id: adminId } })
    if (!admin) throw adminErrors.unauthorized()
    const matched = await this.passwordService.verify(
      oldPassword,
      admin.passwordHash,
    )
    if (!matched) {
      throw new AdminException(
        HttpStatus.BAD_REQUEST,
        'INVALID_PASSWORD',
        '原密码不正确',
      )
    }
    admin.passwordHash = await this.passwordService.hash(newPassword)
    admin.passwordChangedAt = new Date()
    // 改密使所有旧 token 立即失效
    admin.tokenVersion += 1
    await this.adminRepo.save(admin)
    await this.auditService.log(null, {
      adminId: Number(admin.id),
      actorName: admin.username,
      action: 'auth.password.change',
      targetType: 'admin_user',
      targetId: String(admin.id),
      ip: meta.ip,
      userAgent: meta.userAgent,
    })
    this.logger.log(`admin ${admin.username} changed password`)
    return { ok: true, reloginRequired: true }
  }

  private async getDummyHash(): Promise<string> {
    if (!this.dummyHash) {
      this.dummyHash = await this.passwordService.hash(
        randomBytes(16).toString('hex'),
      )
    }
    return this.dummyHash
  }

  private async recordLoginFailure(
    username: string,
    meta: AdminRequestAuditMeta,
    note: string,
  ): Promise<void> {
    const locked = await this.limiter.recordFailure(username)
    await this.auditService.log(null, {
      adminId: null,
      actorName: username,
      action: 'auth.login.failed',
      targetType: 'admin_user',
      note: locked ? `${note}，账号已锁定` : note,
      ip: meta.ip,
      userAgent: meta.userAgent,
    })
  }
}
