import { Injectable, Logger } from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import { DataSource, Repository } from 'typeorm'
import { randomBytes } from 'crypto'
import { AdminUserEntity } from '../user/admin-user.entity'
import { AdminPasswordService } from './admin-password.service'
import { AdminTokenService } from './admin-token.service'
import { AdminAuditService } from '../audit/admin-audit.service'
import { AdminLoginLimiter } from '../common/admin-login-limiter'
import { adminErrors } from '../common/admin-exception'
import { isAdminRole, permissionsForRole } from '../common/admin-permissions'
import type { AdminPermission, AdminRole } from '../common/admin-principal'
import { config } from '../../common/config'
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

const CHANGE_PASSWORD_WINDOW_LIMIT = 5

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
    @InjectDataSource() private readonly dataSource: DataSource,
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
    const failKey = `admin_login_fail:user:${username}`
    const lockKey = `admin_lock:user:${username}`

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
    if (await this.limiter.isLocked(lockKey)) {
      const lockMinutes = Math.max(1, Math.round(config.admin.login.lockSec / 60))
      throw adminErrors.rateLimited(
        `连续登录失败次数过多，请 ${lockMinutes} 分钟后再试`,
      )
    }

    const admin = await this.findByUsernameWithSecret(username)
    if (!admin) {
      // 保持与真实账号相似的耗时，避免通过响应时间判断账号是否存在
      await this.passwordService.verify(password, await this.getDummyHash())
      await this.recordLoginFailure(failKey, lockKey, username, meta, null, '账号不存在')
      throw adminErrors.invalidCredentials()
    }

    const passwordMatched = await this.passwordService.verify(
      password,
      admin.passwordHash,
    )
    // 禁用账号也要先校验密码：避免通过 403 与响应时间枚举有效管理员
    if (!passwordMatched) {
      const locked = await this.limiter.recordFailure(failKey, lockKey)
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

    await this.limiter.clear(failKey, lockKey)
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
    // 改密需要校验原密码，与登录同等对待：窗口限流 + 连续失败锁定
    const failKey = `admin_changepwd_fail:user:${adminId}`
    const lockKey = `admin_changepwd_lock:user:${adminId}`
    const allowed = await this.limiter.consumeWindow(
      `admin_changepwd:user:${adminId}`,
      CHANGE_PASSWORD_WINDOW_LIMIT,
      config.admin.login.windowSec,
    )
    if (!allowed || (await this.limiter.isLocked(lockKey))) {
      throw adminErrors.rateLimited('原密码校验失败次数过多，请稍后再试')
    }

    const admin = await this.findByIdWithSecret(adminId)
    if (!admin) throw adminErrors.unauthorized()
    const matched = await this.passwordService.verify(
      oldPassword,
      admin.passwordHash,
    )
    if (!matched) {
      await this.limiter.recordFailure(failKey, lockKey)
      throw adminErrors.invalidPassword()
    }

    admin.passwordHash = await this.passwordService.hash(newPassword)
    admin.passwordChangedAt = new Date()
    // 改密使所有旧 token 立即失效
    admin.tokenVersion += 1
    await this.dataSource.transaction(async (manager) => {
      await manager.getRepository(AdminUserEntity).save(admin)
      await this.auditService.log(manager, {
        adminId: Number(admin.id),
        actorName: admin.username,
        action: 'auth.password.change',
        targetType: 'admin_user',
        targetId: String(admin.id),
        ip: meta.ip,
        userAgent: meta.userAgent,
      })
    })
    await this.limiter.clear(failKey, lockKey)
    this.logger.log(`admin ${admin.username} changed password`)
    return { ok: true, reloginRequired: true }
  }

  /** 密码列 select:false，仅在登录/改密等确实需要校验时显式取回 */
  private findByUsernameWithSecret(username: string): Promise<AdminUserEntity | null> {
    return this.adminRepo
      .createQueryBuilder('a')
      .addSelect('a.passwordHash')
      .where('a.username = :username', { username })
      .getOne()
  }

  private findByIdWithSecret(id: number): Promise<AdminUserEntity | null> {
    return this.adminRepo
      .createQueryBuilder('a')
      .addSelect('a.passwordHash')
      .where('a.id = :id', { id })
      .getOne()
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
    failKey: string,
    lockKey: string,
    username: string,
    meta: AdminRequestAuditMeta,
    targetId: string | null,
    note: string,
  ): Promise<void> {
    const locked = await this.limiter.recordFailure(failKey, lockKey)
    await this.auditService.log(null, {
      adminId: null,
      actorName: username,
      action: 'auth.login.failed',
      targetType: 'admin_user',
      targetId,
      note: locked ? `${note}，账号已锁定` : note,
      ip: meta.ip,
      userAgent: meta.userAgent,
    })
  }
}
