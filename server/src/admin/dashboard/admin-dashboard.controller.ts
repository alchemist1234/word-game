import { Controller, Get, Query, UseFilters, UseGuards } from '@nestjs/common'
import { AdminDashboardService } from './admin-dashboard.service'
import { AdminDashboardTrendQueryDto } from './dto/admin-dashboard.dto'
import { AdminJwtGuard } from '../common/admin-jwt.guard'
import {
  AdminPermissionsGuard,
  RequirePermission,
} from '../common/admin-permissions.guard'
import { AdminExceptionFilter } from '../common/admin-exception.filter'

@Controller('admin/dashboard')
@UseGuards(AdminJwtGuard, AdminPermissionsGuard)
@UseFilters(AdminExceptionFilter)
@RequirePermission('dashboard.read')
export class AdminDashboardController {
  constructor(private readonly service: AdminDashboardService) {}

  @Get('summary')
  summary() {
    return this.service.summary()
  }

  @Get('trends')
  trends(@Query() query: AdminDashboardTrendQueryDto) {
    return this.service.trends(query)
  }
}
