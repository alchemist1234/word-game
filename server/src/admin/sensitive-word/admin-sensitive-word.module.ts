import { Module } from '@nestjs/common'
import { AdminSensitiveWordService } from './admin-sensitive-word.service'
import { AdminSensitiveWordController } from './admin-sensitive-word.controller'
import { AdminSecurityModule } from '../common/admin-security.module'
import { AdminAuditModule } from '../audit/admin-audit.module'
import { SensitiveWordModule } from '../../sensitive-word/sensitive-word.module'

@Module({
  imports: [
    AdminSecurityModule,
    AdminAuditModule,
    SensitiveWordModule,
  ],
  controllers: [AdminSensitiveWordController],
  providers: [AdminSensitiveWordService],
})
export class AdminSensitiveWordModule {}
