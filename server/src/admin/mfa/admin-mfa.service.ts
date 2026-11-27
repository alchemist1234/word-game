import { Injectable, Logger } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { EntityManager, Repository } from 'typeorm'
import { AdminMfaEntity } from './admin-mfa.entity'
import { buildOtpauthUri, generateTotpSecret, verifyTotpStep } from './totp'
import {
  decryptMfaSecret,
  encryptMfaSecret,
  findRecoveryCode,
  generateRecoveryCodes,
  hashRecoveryCode,
} from './admin-mfa-secret'
import { adminErrors } from '../common/admin-exception'
import { config } from '../../common/config'

export interface AdminMfaStatus {
  enabled: boolean
  enabledAt: Date | null
  recoveryCodesLeft: number
}

export interface AdminMfaSetupResult {
  secret: string
  otpauthUri: string
  recoveryCodes: string[]
}

export interface AdminMfaVerifyResult {
  method: 'totp' | 'recovery'
  recoveryCodesLeft: number
  /** 命中的 TOTP 时间步；恢复码为 undefined。用于防重放 */
  totpStep?: number
}

/**
 * TOTP 生命周期（技术设计 §14.3）。
 * 写操作接收事务 manager，由调用方保证与审计同事务。
 */
@Injectable()
export class AdminMfaService {
  private readonly logger = new Logger(AdminMfaService.name)
  // Guard 每个请求都会问一次启用状态，短 TTL 缓存避免逐请求查库
  private readonly enabledCache = new Map<
    number,
    { value: boolean; expiresAt: number }
  >()
  private static readonly CACHE_TTL_MS = 30_000

  constructor(
    @InjectRepository(AdminMfaEntity)
    private readonly repo: Repository<AdminMfaEntity>,
  ) {}

  async find(adminId: number): Promise<AdminMfaEntity | null> {
    return this.repo.findOne({ where: { adminId } })
  }

  async isEnabled(adminId: number): Promise<boolean> {
    const cached = this.enabledCache.get(adminId)
    if (cached && cached.expiresAt > Date.now()) return cached.value
    try {
      const row = await this.repo.findOne({
        where: { adminId },
        select: { adminId: true, enabledAt: true },
      })
      const value = Boolean(row?.enabledAt)
      this.enabledCache.set(adminId, {
        value,
        expiresAt: Date.now() + AdminMfaService.CACHE_TTL_MS,
      })
      return value
    } catch (error) {
      // 表缺失/DB 抖动时按未开启处理，避免全部管理端接口 500；
      // RBAC 同样会降级到 legacy，权限校验仍然生效
      this.logger.warn(
        `admin MFA state lookup failed: ${(error as Error).message}`,
      )
      return false
    }
  }

  invalidate(adminId: number): void {
    this.enabledCache.delete(adminId)
  }

  async status(adminId: number): Promise<AdminMfaStatus> {
    const row = await this.find(adminId)
    return {
      enabled: Boolean(row?.enabledAt),
      enabledAt: row?.enabledAt ?? null,
      recoveryCodesLeft: row?.recoveryCodesHashed.length ?? 0,
    }
  }

  async beginSetup(
    manager: EntityManager,
    adminId: number,
    accountName: string,
  ): Promise<AdminMfaSetupResult> {
    const repo = manager.getRepository(AdminMfaEntity)
    const existing = await repo.findOne({ where: { adminId } })
    if (existing?.enabledAt) throw adminErrors.mfaAlreadyEnabled()

    const secret = generateTotpSecret()
    const recoveryCodes = generateRecoveryCodes()
    // upsert 避免并发 setup 触发主键冲突
    await repo.upsert(
      {
        adminId,
        secretEncrypted: encryptMfaSecret(secret),
        recoveryCodesHashed: recoveryCodes.map(hashRecoveryCode),
        enabledAt: null,
        lastUsedAt: null,
      },
      ['adminId'],
    )

    return {
      secret,
      otpauthUri: buildOtpauthUri({
        secret,
        accountName,
        issuer: config.admin.mfa.issuer,
      }),
      recoveryCodes,
    }
  }

  async enable(
    manager: EntityManager,
    adminId: number,
    code: string,
  ): Promise<void> {
    const repo = manager.getRepository(AdminMfaEntity)
    const row = await repo.findOne({ where: { adminId } })
    if (!row) throw adminErrors.mfaNotSetup()
    if (row.enabledAt) throw adminErrors.mfaAlreadyEnabled()
    if (verifyTotpStep(this.decryptOrFail(row), code) === null) {
      throw adminErrors.invalidMfaCode()
    }
    row.enabledAt = new Date()
    row.lastUsedAt = new Date()
    await repo.save(row)
    this.invalidate(adminId)
  }

  /**
   * 登录校验：行锁内完成「校验 + 恢复码消费」，
   * 恢复码消费与审计同事务，避免并发重复使用。
   */
  async verifyForLogin(
    manager: EntityManager,
    adminId: number,
    code: string,
  ): Promise<AdminMfaVerifyResult> {
    const repo = manager.getRepository(AdminMfaEntity)
    const row = await repo
      .createQueryBuilder('m')
      .setLock('pessimistic_write')
      .where('m.adminId = :adminId', { adminId })
      .getOne()
    if (!row?.enabledAt) throw adminErrors.mfaNotEnabled()

    const step = verifyTotpStep(this.decryptOrFail(row), code)
    if (step !== null) {
      row.lastUsedAt = new Date()
      await repo.save(row)
      return {
        method: 'totp',
        recoveryCodesLeft: row.recoveryCodesHashed.length,
        totpStep: step,
      }
    }

    const matched = findRecoveryCode(code, row.recoveryCodesHashed)
    if (matched < 0) throw adminErrors.invalidMfaCode()
    const remaining = row.recoveryCodesHashed.filter((_, index) => index !== matched)
    row.recoveryCodesHashed = remaining
    row.lastUsedAt = new Date()
    await repo.save(row)
    return { method: 'recovery', recoveryCodesLeft: remaining.length }
  }

  /** 仅校验 TOTP（关闭/重绑等敏感操作要求验证器动态码） */
  async verifyTotpOnly(adminId: number, code: string): Promise<void> {
    const row = await this.repo.findOne({ where: { adminId } })
    if (!row?.enabledAt) throw adminErrors.mfaNotEnabled()
    if (verifyTotpStep(this.decryptOrFail(row), code) === null) {
      throw adminErrors.invalidMfaCode()
    }
  }

  async disable(manager: EntityManager, adminId: number): Promise<void> {
    await manager.getRepository(AdminMfaEntity).delete({ adminId })
    this.invalidate(adminId)
  }

  async regenerateRecoveryCodes(
    manager: EntityManager,
    adminId: number,
  ): Promise<string[]> {
    const repo = manager.getRepository(AdminMfaEntity)
    const row = await repo.findOne({ where: { adminId } })
    if (!row?.enabledAt) throw adminErrors.mfaNotEnabled()
    const recoveryCodes = generateRecoveryCodes()
    row.recoveryCodesHashed = recoveryCodes.map(hashRecoveryCode)
    await repo.save(row)
    return recoveryCodes
  }

  private decryptOrFail(row: AdminMfaEntity): string {
    try {
      return decryptMfaSecret(row.secretEncrypted)
    } catch (error) {
      // 不含密文本身；用于区分密钥轮换/数据损坏与业务错误
      this.logger.warn(
        `admin MFA secret decrypt failed: ${(error as Error).message}`,
      )
      throw adminErrors.mfaSecretInvalid()
    }
  }
}
