import { Module } from '@nestjs/common'
import { MailModule } from '../../mail/mail.module'
import { AdminMailService } from './admin-mail.service'
import { AdminMailController } from './admin-mail.controller'
import { AdminSecurityModule } from '../common/admin-security.module'
import { AdminAuditModule } from '../audit/admin-audit.module'

@Module({
  imports: [MailModule, AdminSecurityModule, AdminAuditModule],
  controllers: [AdminMailController],
  providers: [AdminMailService],
})
export class AdminMailModule {}
