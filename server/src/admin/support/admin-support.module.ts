import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { ReportEntity } from '../../support/report.entity'
import { SupportTicketEntity } from '../../support/support-ticket.entity'
import { TicketMessageEntity } from '../../support/ticket-message.entity'
import { AdminSupportService } from './admin-support.service'
import { AdminReportController, AdminTicketController } from './admin-support.controller'
import { AdminSecurityModule } from '../common/admin-security.module'
import { AdminAuditModule } from '../audit/admin-audit.module'

@Module({
  imports: [
    TypeOrmModule.forFeature([ReportEntity, SupportTicketEntity, TicketMessageEntity]),
    AdminSecurityModule,
    AdminAuditModule,
  ],
  controllers: [AdminReportController, AdminTicketController],
  providers: [AdminSupportService],
})
export class AdminSupportModule {}
