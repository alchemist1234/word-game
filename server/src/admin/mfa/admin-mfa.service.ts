import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { EntityManager, Repository } from 'typeorm'
import { AdminMfaEntity } from './admin-mfa.entity'
import {
  buildOtpauthUri,
  generateTotpSecret,
  verifyTotp,
} from './totp'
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
}

/**
 * TOTP 生命周期（技术设计 §14.3）。
 * 写操作接收事务 manager，由调用方保证与审计同事务。
 */
@Injectable()
export class AdminMfaService {
  constructor(
    @InjectRepository(AdminMfaEntity)
    private readonly repo: Repository<AdminMfaEntity>,
  ) {}

  async find(adminId: number): Promise<AdminMfaEntity | null> {
    return this.repo.findOne({ where: { adminId } })
  }

  async isEnabled(adminId: number): Promise<boolean> {
    const row = await this.repo.findOne({
      where: { adminId },
      select: { adminId: true, enabledAt: true },
    })
    return row?.enabledAt !== null && row?.enabledAt !== undefined
  }

  async status(adminId: number): Promise<AdminMfaStatus> {
    const row = await this.find(adminId)
    return {
      enabled: Boolean(row?.enabledAt),
      enabledAt: row?.enabledAt ?? null,
      recoveryCodesLeft: row?.recoveryCodesHashed.length ?? 0,
    }
  }

  shouldRequire(role: string): boolean {
    return config.admin.mfa.enforced && role === 'super_admin'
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
    const entity = existing ?? repo.create({ adminId })
    entity.secretEncrypted = encryptMfaSecret(secret)
    entity.recoveryCodesHashed = recoveryCodes.map(hashRecoveryCode)
    entity.enabledAt = null
    entity.lastUsedAt = null
    await repo.save(entity)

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
    if (!verifyTotp(this.decryptOrFail(row), code)) {
      throw adminErrors.invalidMfaCode()
    }
    row.enabledAt = new Date()
    row.lastUsedAt = new Date()
    await repo.save(row)
  }

  async verifyForLogin(
    adminId: number,
    code: string,
  ): Promise<AdminMfaVerifyResult> {
    const row = await this.repo.findOne({ where: { adminId } })
    if (!row?.enabledAt) throw adminErrors.mfaNotEnabled()

    if (verifyTotp(this.decryptOrFail(row), code)) {
      row.lastUsedAt = new Date()
      await this.repo.save(row)
      return {
        method: 'totp',
        recoveryCodesLeft: row.recoveryCodesHashed.length,
      }
    }

    const matched = findRecoveryCode(code, row.recoveryCodesHashed)
    if (matched < 0) throw adminErrors.invalidMfaCode()
    const remaining = row.recoveryCodesHashed.filter((_, index) => index !== matched)
    row.recoveryCodesHashed = remaining
    row.lastUsedAt = new Date()
    await this.repo.save(row)
    return { method: 'recovery', recoveryCodesLeft: remaining.length }
  }

  /** 仅校验 TOTP（关闭/重绑等敏感操作要求验证器动态码） */
  async verifyTotpOnly(adminId: number, code: string): Promise<void> {
    const row = await this.repo.findOne({ where: { adminId } })
    if (!row?.enabledAt) throw adminErrors.mfaNotEnabled()
    if (!verifyTotp(this.decryptOrFail(row), code)) {
      throw adminErrors.invalidMfaCode()
    }
  }

  async disable(manager: EntityManager, adminId: number): Promise<void> {
    await manager.getRepository(AdminMfaEntity).delete({ adminId })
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
    } catch {
      throw adminErrors.mfaSecretInvalid()
    }
  }
}
