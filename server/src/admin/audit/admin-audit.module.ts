import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { AdminAuditEntity } from './admin-audit.entity'
import { AdminAuditService } from './admin-audit.service'
import { AdminAuditController } from './admin-audit.controller'
import { AdminSecurityModule } from '../common/admin-security.module'

@Module({
  imports: [TypeOrmModule.forFeature([AdminAuditEntity]), AdminSecurityModule],
  controllers: [AdminAuditController],
  providers: [AdminAuditService],
  exports: [AdminAuditService],
})
export class AdminAuditModule {}
