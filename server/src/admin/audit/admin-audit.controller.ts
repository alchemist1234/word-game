import { Controller, Get, Query, UseFilters, UseGuards } from '@nestjs/common'
import { AdminAuditService } from './admin-audit.service'
import { AdminAuditQueryDto } from './dto/admin-audit.dto'
import { AdminJwtGuard } from '../common/admin-jwt.guard'
import { AdminPermissionsGuard } from '../common/admin-permissions.guard'
import { RequirePermission } from '../common/admin-permissions.guard'
import { AdminExceptionFilter } from '../common/admin-exception.filter'

@Controller('admin/audit-logs')
@UseGuards(AdminJwtGuard, AdminPermissionsGuard)
@UseFilters(AdminExceptionFilter)
export class AdminAuditController {
  constructor(private readonly auditService: AdminAuditService) {}

  @Get()
  @RequirePermission('audit.read')
  list(@Query() query: AdminAuditQueryDto) {
    return this.auditService.list(query)
  }
}
