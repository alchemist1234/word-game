import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { ReportEntity } from './report.entity'
import { SupportTicketEntity } from './support-ticket.entity'
import { TicketMessageEntity } from './ticket-message.entity'
import { SupportService } from './support.service'
import { ReportController, SupportTicketController } from './support.controller'
import { AuthModule } from '../auth/auth.module'

@Module({
  imports: [
    TypeOrmModule.forFeature([ReportEntity, SupportTicketEntity, TicketMessageEntity]),
    AuthModule,
  ],
  controllers: [ReportController, SupportTicketController],
  providers: [SupportService],
  exports: [SupportService, TypeOrmModule],
})
export class SupportModule {}
