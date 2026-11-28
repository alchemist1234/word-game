import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
  UseFilters,
  UseGuards,
} from '@nestjs/common'
import { AdminAnnouncementService } from './admin-announcement.service'
import {
  AdminAnnouncementQueryDto,
  CreateAnnouncementDto,
  UpdateAnnouncementDto,
} from './dto/admin-announcement.dto'
import { AdminJwtGuard } from '../common/admin-jwt.guard'
import {
  AdminPermissionsGuard,
  RequirePermission,
} from '../common/admin-permissions.guard'
import { AdminExceptionFilter } from '../common/admin-exception.filter'
import { CurrentAdmin } from '../common/current-admin.decorator'
import { requestAuditMeta } from '../common/request-meta'
import type { AdminPrincipal, AdminRequestMeta } from '../common/admin-principal'

@Controller('admin/announcements')
@UseGuards(AdminJwtGuard, AdminPermissionsGuard)
@UseFilters(AdminExceptionFilter)
@RequirePermission('announcement.read')
export class AdminAnnouncementController {
  constructor(private readonly service: AdminAnnouncementService) {}

  @Get()
  list(@Query() query: AdminAnnouncementQueryDto) {
    return this.service.list(query)
  }

  @Post()
  @RequirePermission('announcement.manage')
  create(
    @Body() body: CreateAnnouncementDto,
    @CurrentAdmin() admin: AdminPrincipal,
    @Req() req: AdminRequestMeta,
  ) {
    return this.service.create(body, admin, requestAuditMeta(req))
  }

  @Patch(':id')
  @RequirePermission('announcement.manage')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: UpdateAnnouncementDto,
    @CurrentAdmin() admin: AdminPrincipal,
    @Req() req: AdminRequestMeta,
  ) {
    return this.service.update(id, body, admin, requestAuditMeta(req))
  }

  @Post(':id/publish')
  @HttpCode(200)
  @RequirePermission('announcement.manage')
  publish(
    @Param('id', ParseIntPipe) id: number,
    @CurrentAdmin() admin: AdminPrincipal,
    @Req() req: AdminRequestMeta,
  ) {
    return this.service.publish(id, admin, requestAuditMeta(req))
  }

  @Post(':id/archive')
  @HttpCode(200)
  @RequirePermission('announcement.manage')
  archive(
    @Param('id', ParseIntPipe) id: number,
    @CurrentAdmin() admin: AdminPrincipal,
    @Req() req: AdminRequestMeta,
  ) {
    return this.service.archive(id, admin, requestAuditMeta(req))
  }
}
