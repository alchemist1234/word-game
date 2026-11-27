import { Injectable } from '@nestjs/common'
import { JwtService } from '@nestjs/jwt'
import { randomBytes } from 'crypto'
import type {
  AdminJwtPayload,
  AdminMfaTicketPayload,
  AdminRole,
} from '../common/admin-principal'
import { adminErrors } from '../common/admin-exception'
import { config } from '../../common/config'

interface TokenSubject {
  id: number
  role: AdminRole
  tokenVersion: number
}

interface MfaTicketSubject {
  id: number
  tokenVersion: number
}

/** 管理端 token 签发（独立 secret，TTL 2h，无 refresh token） */
@Injectable()
export class AdminTokenService {
  constructor(private readonly jwtService: JwtService) {}

  sign(subject: TokenSubject): string {
    const payload: AdminJwtPayload = {
      sub: subject.id,
      role: subject.role,
      type: 'admin',
      ver: subject.tokenVersion,
    }
    return this.jwtService.sign(payload)
  }

  /** MFA 一次性票据：5 分钟，仅用于完成登录第二步（jti 由服务端消费） */
  signMfaTicket(subject: MfaTicketSubject): string {
    const payload: AdminMfaTicketPayload = {
      sub: subject.id,
      type: 'admin-mfa',
      ver: subject.tokenVersion,
      jti: randomBytes(16).toString('hex'),
    }
    return this.jwtService.sign(payload, {
      expiresIn: config.admin.mfa.ticketTtlSeconds,
    })
  }

  verifyMfaTicket(ticket: string): AdminMfaTicketPayload {
    let payload: AdminMfaTicketPayload
    try {
      payload = this.jwtService.verify<AdminMfaTicketPayload>(ticket)
    } catch {
      throw adminErrors.invalidMfaTicket()
    }
    if (payload.type !== 'admin-mfa') throw adminErrors.invalidMfaTicket()
    const id = Number(payload.sub)
    if (!Number.isInteger(id) || id <= 0) throw adminErrors.invalidMfaTicket()
    if (typeof payload.jti !== 'string' || payload.jti.length === 0) {
      throw adminErrors.invalidMfaTicket()
    }
    return payload
  }
}
