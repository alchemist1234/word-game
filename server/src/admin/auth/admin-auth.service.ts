import { Injectable, Logger } from '@nestjs/common'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import { DataSource, Repository } from 'typeorm'
import { randomBytes } from 'crypto'
import { AdminUserEntity } from '../user/admin-user.entity'
import { AdminPasswordService } from './admin-password.service'
import { AdminTokenService } from './admin-token.service'
import { AdminAuditService } from '../audit/admin-audit.service'
import { AdminLoginLimiter } from '../common/admin-login-limiter'
import { AdminRoleService } from '../role/admin-role.service'
import { AdminMfaService, type AdminMfaStatus } from '../mfa/admin-mfa.service'
import { adminErrors } from '../common/admin-exception'
import { isAdminRole } from '../common/admin-permissions'
import {
  MFA_REQUIRED_ROLES,
  type AdminPermission,
  type AdminRole,
  type AdminPrincipal,
} from '../common/admin-principal'
import { config } from '../../common/config'
import type { AdminRequestAuditMeta } from '../common/request-meta'

export interface AdminProfileView {
  id: number
  username: string
  displayName: string
  role: AdminRole
  roleCodes: AdminRole[]
  status: string
  permissions: AdminPermission[]
  mfaEnabled: boolean
  lastLoginAt: Date | null
  createdAt: Date
}

export interface AdminLoginResult {
  token: string
  admin: AdminProfileView
}

export interface AdminMfaChallenge {
  mfaRequired: true
  mfaTicket: string
}

export type AdminLoginResponse = AdminLoginResult | AdminMfaChallenge

export interface AdminMfaStatusView extends AdminMfaStatus {
  required: boolean
  enforced: boolean
}

const CHANGE_PASSWORD_WINDOW_LIMIT = 5
const MFA_VERIFY_WINDOW_LIMIT = 5
const SECURITY_PASSWORD_WINDOW_LIMIT = 5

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
    private readonly roleService: AdminRoleService,
    private readonly mfaService: AdminMfaService,
  ) {}

  async login(
    rawUsername: string,
    password: string,
    meta: AdminRequestAuditMeta,
  ): Promise<AdminLoginResponse> {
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
    if (!isAdminRole(admin.role)) {
      throw adminErrors.unauthorized('账号角色异常')
    }

    await this.limiter.clear(failKey, lockKey)

    // 已开启 MFA：密码通过后进入第二步，不发正式 token
    if (await this.mfaService.isEnabled(Number(admin.id))) {
      return {
        mfaRequired: true,
        mfaTicket: this.tokenService.signMfaTicket({
          id: Number(admin.id),
          tokenVersion: admin.tokenVersion,
        }),
      }
    }

    const lastLoginAt = new Date()
    await this.adminRepo.update(admin.id, { lastLoginAt })
    admin.lastLoginAt = lastLoginAt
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
    return { token, admin: await this.toProfile(admin) }
  }

  /** MFA 第二步：票据 + TOTP/恢复码 → 正式 token */
  async verifyMfaLogin(
    ticket: string,
    code: string,
    meta: AdminRequestAuditMeta,
  ): Promise<AdminLoginResult> {
    const payload = this.tokenService.verifyMfaTicket(ticket)
    const adminId = Number(payload.sub)
    const allowed = await this.limiter.consumeWindow(
      `admin_mfa_verify:user:${adminId}`,
      MFA_VERIFY_WINDOW_LIMIT,
      config.admin.login.windowSec,
    )
    if (!allowed) {
      throw adminErrors.rateLimited('验证码尝试过于频繁，请稍后再试')
    }

    const admin = await this.adminRepo.findOne({ where: { id: adminId } })
    if (!admin || admin.status !== 'active') {
      throw adminErrors.unauthorized()
    }
    if (payload.ver !== admin.tokenVersion) {
      throw adminErrors.unauthorized('登录状态已失效，请重新登录')
    }
    if (!isAdminRole(admin.role)) {
      throw adminErrors.unauthorized('账号角色异常')
    }

    // 行锁内校验并消费恢复码；恢复码使用审计与消费同事务
    let verified
    try {
      verified = await this.dataSource.transaction(async (manager) => {
        const result = await this.mfaService.verifyForLogin(manager, adminId, code)
        if (result.method === 'recovery') {
          await this.auditService.log(manager, {
            adminId,
            actorName: admin.username,
            action: 'auth.mfa.recovery_used',
            targetType: 'admin_user',
            targetId: String(adminId),
            after: { recoveryCodesLeft: result.recoveryCodesLeft },
            ip: meta.ip,
            userAgent: meta.userAgent,
          })
        }
        return result
      })
    } catch (error) {
      await this.auditService.log(null, {
        adminId,
        actorName: admin.username,
        action: 'auth.mfa.failed',
        targetType: 'admin_user',
        targetId: String(adminId),
        ip: meta.ip,
        userAgent: meta.userAgent,
      })
      throw error
    }

    // 防重放：同一票据只能换取一次 token；同一 TOTP 时间步只能成功一次。
    // 先消费票据再消费时间步，避免重放票据顺带烧掉一枚有效验证码。
    const ticketClaimed = await this.limiter.claimOnce(
      `admin_mfa_ticket:${payload.jti}`,
      config.admin.mfa.ticketTtlSeconds,
    )
    if (!ticketClaimed) {
      await this.auditService.log(null, {
        adminId,
        actorName: admin.username,
        action: 'auth.mfa.failed',
        targetType: 'admin_user',
        targetId: String(adminId),
        note: '票据已使用',
        ip: meta.ip,
        userAgent: meta.userAgent,
      })
      throw adminErrors.invalidMfaTicket()
    }
    if (verified.totpStep !== undefined) {
      const stepClaimed = await this.limiter.claimOnce(
        `admin_mfa_step:${adminId}:${verified.totpStep}`,
        90,
      )
      if (!stepClaimed) {
        await this.auditService.log(null, {
          adminId,
          actorName: admin.username,
          action: 'auth.mfa.failed',
          targetType: 'admin_user',
          targetId: String(adminId),
          note: '验证码重放',
          ip: meta.ip,
          userAgent: meta.userAgent,
        })
        throw adminErrors.invalidMfaCode()
      }
    }

    const lastLoginAt = new Date()
    await this.adminRepo.update(admin.id, { lastLoginAt })
    admin.lastLoginAt = lastLoginAt
    const token = this.tokenService.sign({
      id: adminId,
      role: admin.role,
      tokenVersion: admin.tokenVersion,
    })
    await this.auditService.log(null, {
      adminId,
      actorName: admin.username,
      action: 'auth.login.success',
      targetType: 'admin_user',
      targetId: String(adminId),
      note: 'MFA',
      ip: meta.ip,
      userAgent: meta.userAgent,
    })
    return { token, admin: await this.toProfile(admin) }
  }

  async me(adminId: number): Promise<AdminProfileView> {
    const admin = await this.adminRepo.findOne({ where: { id: adminId } })
    if (!admin || admin.status !== 'active') {
      throw adminErrors.unauthorized()
    }
    return this.toProfile(admin)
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

  async mfaStatus(principal: AdminPrincipal): Promise<AdminMfaStatusView> {
    const status = await this.mfaService.status(principal.id)
    const roles =
      principal.roleCodes.length > 0 ? principal.roleCodes : [principal.role]
    return {
      ...status,
      required: roles.some((role) => MFA_REQUIRED_ROLES.includes(role)),
      enforced: config.admin.mfa.enforced,
    }
  }

  async beginMfaSetup(
    principal: AdminPrincipal,
    meta: AdminRequestAuditMeta,
  ): Promise<{ secret: string; otpauthUri: string; recoveryCodes: string[] }> {
    return this.dataSource.transaction(async (manager) => {
      const setup = await this.mfaService.beginSetup(
        manager,
        principal.id,
        principal.username,
      )
      await this.auditService.log(manager, {
        adminId: principal.id,
        actorName: principal.username,
        action: 'auth.mfa.setup',
        targetType: 'admin_user',
        targetId: String(principal.id),
        ip: meta.ip,
        userAgent: meta.userAgent,
      })
      return setup
    })
  }

  async enableMfa(
    principal: AdminPrincipal,
    password: string,
    code: string,
    meta: AdminRequestAuditMeta,
  ): Promise<AdminMfaStatusView> {
    await this.assertPasswordWithLimit(principal.id, password)
    await this.dataSource.transaction(async (manager) => {
      await this.mfaService.enable(manager, principal.id, code)
      await this.auditService.log(manager, {
        adminId: principal.id,
        actorName: principal.username,
        action: 'auth.mfa.enable',
        targetType: 'admin_user',
        targetId: String(principal.id),
        ip: meta.ip,
        userAgent: meta.userAgent,
      })
    })
    return this.mfaStatus(principal)
  }

  async disableMfa(
    principal: AdminPrincipal,
    password: string,
    code: string,
    meta: AdminRequestAuditMeta,
  ): Promise<{ ok: true }> {
    await this.assertPasswordWithLimit(principal.id, password)
    const failKey = `admin_mfa_manage_fail:user:${principal.id}`
    const lockKey = `admin_mfa_manage_lock:user:${principal.id}`
    if (await this.limiter.isLocked(lockKey)) {
      throw adminErrors.rateLimited('验证码尝试次数过多，请稍后再试')
    }
    const allowed = await this.limiter.consumeWindow(
      `admin_mfa_manage:user:${principal.id}`,
      MFA_VERIFY_WINDOW_LIMIT,
      config.admin.login.windowSec,
    )
    if (!allowed) {
      throw adminErrors.rateLimited('验证码尝试次数过多，请稍后再试')
    }
    try {
      await this.mfaService.verifyTotpOnly(principal.id, code)
    } catch (error) {
      await this.limiter.recordFailure(failKey, lockKey)
      await this.auditService.log(null, {
        adminId: principal.id,
        actorName: principal.username,
        action: 'auth.mfa.failed',
        targetType: 'admin_user',
        targetId: String(principal.id),
        note: '关闭二次验证失败',
        ip: meta.ip,
        userAgent: meta.userAgent,
      })
      throw error
    }
    await this.limiter.clear(failKey, lockKey)
    await this.dataSource.transaction(async (manager) => {
      await this.mfaService.disable(manager, principal.id)
      await this.auditService.log(manager, {
        adminId: principal.id,
        actorName: principal.username,
        action: 'auth.mfa.disable',
        targetType: 'admin_user',
        targetId: String(principal.id),
        ip: meta.ip,
        userAgent: meta.userAgent,
      })
    })
    return { ok: true }
  }

  async regenerateRecoveryCodes(
    principal: AdminPrincipal,
    password: string,
    meta: AdminRequestAuditMeta,
  ): Promise<{ recoveryCodes: string[] }> {
    await this.assertPasswordWithLimit(principal.id, password)
    const recoveryCodes = await this.dataSource.transaction(async (manager) => {
      const codes = await this.mfaService.regenerateRecoveryCodes(
        manager,
        principal.id,
      )
      await this.auditService.log(manager, {
        adminId: principal.id,
        actorName: principal.username,
        action: 'auth.mfa.recovery_regenerate',
        targetType: 'admin_user',
        targetId: String(principal.id),
        after: { count: codes.length },
        ip: meta.ip,
        userAgent: meta.userAgent,
      })
      return codes
    })
    return { recoveryCodes }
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

  /** 敏感操作（关闭 MFA/重置恢复码）的密码校验同样限流 */
  private async assertPasswordWithLimit(
    adminId: number,
    password: string,
  ): Promise<void> {
    const failKey = `admin_security_fail:user:${adminId}`
    const lockKey = `admin_security_lock:user:${adminId}`
    if (await this.limiter.isLocked(lockKey)) {
      throw adminErrors.rateLimited('密码校验失败次数过多，请稍后再试')
    }
    const allowed = await this.limiter.consumeWindow(
      `admin_security:user:${adminId}`,
      SECURITY_PASSWORD_WINDOW_LIMIT,
      config.admin.login.windowSec,
    )
    if (!allowed) {
      throw adminErrors.rateLimited('密码校验失败次数过多，请稍后再试')
    }
    const admin = await this.findByIdWithSecret(adminId)
    if (!admin) throw adminErrors.unauthorized()
    const matched = await this.passwordService.verify(password, admin.passwordHash)
    if (!matched) {
      const locked = await this.limiter.recordFailure(failKey, lockKey)
      if (locked) {
        throw adminErrors.rateLimited('密码错误次数过多，请稍后再试')
      }
      throw adminErrors.invalidPassword()
    }
    await this.limiter.clear(failKey, lockKey)
  }

  private async toProfile(admin: AdminUserEntity): Promise<AdminProfileView> {
    if (!isAdminRole(admin.role)) {
      throw adminErrors.unauthorized('账号角色异常')
    }
    const adminId = Number(admin.id)
    return {
      id: adminId,
      username: admin.username,
      displayName: admin.displayName,
      role: admin.role,
      roleCodes: this.roleService.roleCodesForAdmin(adminId),
      status: admin.status,
      permissions: this.roleService.permissionsForAdmin(adminId, admin.role),
      mfaEnabled: await this.mfaService.isEnabled(adminId),
      lastLoginAt: admin.lastLoginAt,
      createdAt: admin.createdAt,
    }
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
