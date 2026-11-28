import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Req,
  UseFilters,
  UseGuards,
} from '@nestjs/common'
import { AdminSupportService } from './admin-support.service'
import {
  AdminReportQueryDto,
  AdminTicketQueryDto,
  AdminTicketReplyDto,
  AdminTicketStatusDto,
  ResolveReportDto,
} from './dto/admin-support.dto'
import { AdminJwtGuard } from '../common/admin-jwt.guard'
import {
  AdminPermissionsGuard,
  RequirePermission,
} from '../common/admin-permissions.guard'
import { AdminExceptionFilter } from '../common/admin-exception.filter'
import { CurrentAdmin } from '../common/current-admin.decorator'
import { requestAuditMeta } from '../common/request-meta'
import type { AdminPrincipal, AdminRequestMeta } from '../common/admin-principal'

@Controller('admin/reports')
@UseGuards(AdminJwtGuard, AdminPermissionsGuard)
@UseFilters(AdminExceptionFilter)
export class AdminReportController {
  constructor(private readonly service: AdminSupportService) {}

  @Get()
  @RequirePermission('report.read')
  list(@Query() query: AdminReportQueryDto) {
    return this.service.listReports(query)
  }

  @Get(':id')
  @RequirePermission('report.read')
  detail(@Param('id', ParseIntPipe) id: number) {
    return this.service.getReport(id)
  }

  @Post(':id/take')
  @HttpCode(200)
  @RequirePermission('report.handle')
  take(
    @Param('id', ParseIntPipe) id: number,
    @CurrentAdmin() admin: AdminPrincipal,
    @Req() req: AdminRequestMeta,
  ) {
    return this.service.takeReport(id, admin, requestAuditMeta(req))
  }

  @Post(':id/resolve')
  @HttpCode(200)
  @RequirePermission('report.handle')
  resolve(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: ResolveReportDto,
    @CurrentAdmin() admin: AdminPrincipal,
    @Req() req: AdminRequestMeta,
  ) {
    return this.service.resolveReport(id, body, admin, requestAuditMeta(req))
  }
}

@Controller('admin/support/tickets')
@UseGuards(AdminJwtGuard, AdminPermissionsGuard)
@UseFilters(AdminExceptionFilter)
export class AdminTicketController {
  constructor(private readonly service: AdminSupportService) {}

  @Get()
  @RequirePermission('ticket.read')
  list(@Query() query: AdminTicketQueryDto) {
    return this.service.listTickets(query)
  }

  @Get(':id')
  @RequirePermission('ticket.read')
  detail(@Param('id', ParseIntPipe) id: number) {
    return this.service.getTicket(id)
  }

  @Post(':id/take')
  @HttpCode(200)
  @RequirePermission('ticket.handle')
  take(
    @Param('id', ParseIntPipe) id: number,
    @CurrentAdmin() admin: AdminPrincipal,
    @Req() req: AdminRequestMeta,
  ) {
    return this.service.takeTicket(id, admin, requestAuditMeta(req))
  }

  @Post(':id/messages')
  @HttpCode(200)
  @RequirePermission('ticket.handle')
  reply(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: AdminTicketReplyDto,
    @CurrentAdmin() admin: AdminPrincipal,
    @Req() req: AdminRequestMeta,
  ) {
    return this.service.replyTicket(id, body, admin, requestAuditMeta(req))
  }

  @Post(':id/status')
  @HttpCode(200)
  @RequirePermission('ticket.handle')
  setStatus(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: AdminTicketStatusDto,
    @CurrentAdmin() admin: AdminPrincipal,
    @Req() req: AdminRequestMeta,
  ) {
    return this.service.setTicketStatus(id, body.status, admin, requestAuditMeta(req))
  }
}
