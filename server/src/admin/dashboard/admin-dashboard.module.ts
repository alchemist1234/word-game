import { Module } from '@nestjs/common'
import { AdminDashboardService } from './admin-dashboard.service'
import { AdminDashboardController } from './admin-dashboard.controller'
import { AdminSecurityModule } from '../common/admin-security.module'

@Module({
  imports: [AdminSecurityModule],
  controllers: [AdminDashboardController],
  providers: [AdminDashboardService],
})
export class AdminDashboardModule {}
