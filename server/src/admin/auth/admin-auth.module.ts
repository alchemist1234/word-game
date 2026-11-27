import { Module } from '@nestjs/common'
import type Redis from 'ioredis'
import { AdminAuthController } from './admin-auth.controller'
import { AdminAuthService } from './admin-auth.service'
import { AdminPasswordService } from './admin-password.service'
import { AdminTokenService } from './admin-token.service'
import { AdminLoginLimiter } from '../common/admin-login-limiter'
import { AdminSecurityModule } from '../common/admin-security.module'
import { AdminAuditModule } from '../audit/admin-audit.module'
import { REDIS_TOKEN } from '../../common/redis.module'

@Module({
  imports: [AdminSecurityModule, AdminAuditModule],
  controllers: [AdminAuthController],
  providers: [
    AdminAuthService,
    AdminPasswordService,
    AdminTokenService,
    {
      provide: AdminLoginLimiter,
      useFactory: (redis: Redis) => new AdminLoginLimiter(redis),
      inject: [REDIS_TOKEN],
    },
  ],
  exports: [AdminAuthService, AdminPasswordService],
})
export class AdminAuthModule {}
