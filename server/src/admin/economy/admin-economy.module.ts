import { Module } from '@nestjs/common'
import { EconomyModule } from '../../economy/economy.module'
import { AdminEconomyService } from './admin-economy.service'
import {
  AdminEconomyController,
  AdminUserEconomyController,
} from './admin-economy.controller'
import { AdminSecurityModule } from '../common/admin-security.module'
import { AdminAuditModule } from '../audit/admin-audit.module'

@Module({
  imports: [EconomyModule, AdminSecurityModule, AdminAuditModule],
  controllers: [AdminUserEconomyController, AdminEconomyController],
  providers: [AdminEconomyService],
})
export class AdminEconomyModule {}
