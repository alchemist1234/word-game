import {
  Body,
  Controller,
  Delete,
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
import { AdminSensitiveWordService } from './admin-sensitive-word.service'
import {
  AdminSensitiveWordQueryDto,
  CreateSensitiveWordDto,
  UpdateSensitiveWordDto,
} from './dto/admin-sensitive-word.dto'
import { AdminJwtGuard } from '../common/admin-jwt.guard'
import {
  AdminPermissionsGuard,
  RequirePermission,
} from '../common/admin-permissions.guard'
import { AdminExceptionFilter } from '../common/admin-exception.filter'
import { CurrentAdmin } from '../common/current-admin.decorator'
import { requestAuditMeta } from '../common/request-meta'
import type { AdminPrincipal, AdminRequestMeta } from '../common/admin-principal'

@Controller('admin/sensitive-words')
@UseGuards(AdminJwtGuard, AdminPermissionsGuard)
@UseFilters(AdminExceptionFilter)
export class AdminSensitiveWordController {
  constructor(private readonly service: AdminSensitiveWordService) {}

  @Get()
  @RequirePermission('sensitive_word.read')
  list(@Query() query: AdminSensitiveWordQueryDto) {
    return this.service.list(query)
  }

  @Post()
  @RequirePermission('sensitive_word.write')
  create(
    @Body() body: CreateSensitiveWordDto,
    @CurrentAdmin() admin: AdminPrincipal,
    @Req() req: AdminRequestMeta,
  ) {
    return this.service.create(body, admin, requestAuditMeta(req))
  }

  @Post('refresh')
  @HttpCode(200)
  @RequirePermission('sensitive_word.refresh')
  refresh(
    @CurrentAdmin() admin: AdminPrincipal,
    @Req() req: AdminRequestMeta,
  ) {
    return this.service.refresh(admin, requestAuditMeta(req))
  }

  @Patch(':id')
  @RequirePermission('sensitive_word.write')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: UpdateSensitiveWordDto,
    @CurrentAdmin() admin: AdminPrincipal,
    @Req() req: AdminRequestMeta,
  ) {
    return this.service.update(id, body, admin, requestAuditMeta(req))
  }

  @Delete(':id')
  @RequirePermission('sensitive_word.write')
  remove(
    @Param('id', ParseIntPipe) id: number,
    @CurrentAdmin() admin: AdminPrincipal,
    @Req() req: AdminRequestMeta,
  ) {
    return this.service.remove(id, admin, requestAuditMeta(req))
  }
}
