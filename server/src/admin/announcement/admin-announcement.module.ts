import { Module } from '@nestjs/common'
import { AnnouncementModule } from '../../announcement/announcement.module'
import { AdminAnnouncementService } from './admin-announcement.service'
import { AdminAnnouncementController } from './admin-announcement.controller'
import { AdminSecurityModule } from '../common/admin-security.module'
import { AdminAuditModule } from '../audit/admin-audit.module'

@Module({
  imports: [AnnouncementModule, AdminSecurityModule, AdminAuditModule],
  controllers: [AdminAnnouncementController],
  providers: [AdminAnnouncementService],
})
export class AdminAnnouncementModule {}
