import { Injectable } from '@nestjs/common'
import { JwtService } from '@nestjs/jwt'
import type { AdminJwtPayload, AdminRole } from '../common/admin-principal'

interface TokenSubject {
  id: number
  role: AdminRole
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
}
