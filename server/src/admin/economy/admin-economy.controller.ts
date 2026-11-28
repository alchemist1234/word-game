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
import { AdminEconomyService } from './admin-economy.service'
import {
  AdjustEconomyDto,
  EconomyLedgerQueryDto,
  RejectAdjustmentDto,
} from './dto/admin-economy.dto'
import { AdminPageQueryDto } from '../common/pagination.dto'
import { AdminJwtGuard } from '../common/admin-jwt.guard'
import {
  AdminPermissionsGuard,
  RequirePermission,
} from '../common/admin-permissions.guard'
import { AdminExceptionFilter } from '../common/admin-exception.filter'
import { CurrentAdmin } from '../common/current-admin.decorator'
import { requestAuditMeta } from '../common/request-meta'
import type { AdminPrincipal, AdminRequestMeta } from '../common/admin-principal'

@Controller('admin/users')
@UseGuards(AdminJwtGuard, AdminPermissionsGuard)
@UseFilters(AdminExceptionFilter)
export class AdminUserEconomyController {
  constructor(private readonly service: AdminEconomyService) {}

  @Get(':id/economy-ledger')
  @RequirePermission('economy.read')
  ledger(
    @Param('id', ParseIntPipe) id: number,
    @Query() query: EconomyLedgerQueryDto,
  ) {
    return this.service.userLedger(id, query)
  }

  @Post(':id/economy-adjustments')
  @HttpCode(200)
  @RequirePermission('economy.adjust')
  adjust(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: AdjustEconomyDto,
    @CurrentAdmin() admin: AdminPrincipal,
    @Req() req: AdminRequestMeta,
  ) {
    return this.service.adjust(id, body, admin, requestAuditMeta(req))
  }
}

@Controller('admin/economy')
@UseGuards(AdminJwtGuard, AdminPermissionsGuard)
@UseFilters(AdminExceptionFilter)
export class AdminEconomyController {
  constructor(private readonly service: AdminEconomyService) {}

  @Get('pending')
  @RequirePermission('economy.read')
  pending(@Query() query: AdminPageQueryDto) {
    return this.service.pending(query)
  }

  @Post('pending/:id/approve')
  @HttpCode(200)
  @RequirePermission('economy.approve_large')
  approve(
    @Param('id', ParseIntPipe) id: number,
    @CurrentAdmin() admin: AdminPrincipal,
    @Req() req: AdminRequestMeta,
  ) {
    return this.service.approve(id, admin, requestAuditMeta(req))
  }

  @Post('pending/:id/reject')
  @HttpCode(200)
  @RequirePermission('economy.approve_large')
  reject(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: RejectAdjustmentDto,
    @CurrentAdmin() admin: AdminPrincipal,
    @Req() req: AdminRequestMeta,
  ) {
    return this.service.reject(id, body.note, admin, requestAuditMeta(req))
  }
}
