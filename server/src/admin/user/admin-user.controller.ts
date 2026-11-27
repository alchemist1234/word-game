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
import { AdminUserService } from './admin-user.service'
import {
  AdminUserListQueryDto,
  CreateAdminUserDto,
  ResetAdminPasswordDto,
  UpdateAdminUserDto,
} from './dto/admin-user.dto'
import { AdminJwtGuard } from '../common/admin-jwt.guard'
import {
  AdminPermissionsGuard,
  RequirePermission,
} from '../common/admin-permissions.guard'
import { AdminExceptionFilter } from '../common/admin-exception.filter'
import { CurrentAdmin } from '../common/current-admin.decorator'
import { requestAuditMeta } from '../common/request-meta'
import type { AdminPrincipal, AdminRequestMeta } from '../common/admin-principal'

@Controller('admin/admins')
@UseGuards(AdminJwtGuard, AdminPermissionsGuard)
@UseFilters(AdminExceptionFilter)
@RequirePermission('admin.manage')
export class AdminUserController {
  constructor(private readonly userService: AdminUserService) {}

  @Get()
  list(@Query() query: AdminUserListQueryDto) {
    return this.userService.list(query)
  }

  @Post()
  @HttpCode(201)
  create(
    @Body() body: CreateAdminUserDto,
    @CurrentAdmin() admin: AdminPrincipal,
    @Req() req: AdminRequestMeta,
  ) {
    return this.userService.create(body, admin, requestAuditMeta(req))
  }

  @Patch(':id')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: UpdateAdminUserDto,
    @CurrentAdmin() admin: AdminPrincipal,
    @Req() req: AdminRequestMeta,
  ) {
    return this.userService.update(id, body, admin, requestAuditMeta(req))
  }

  @Post(':id/disable')
  @HttpCode(200)
  disable(
    @Param('id', ParseIntPipe) id: number,
    @CurrentAdmin() admin: AdminPrincipal,
    @Req() req: AdminRequestMeta,
  ) {
    return this.userService.disable(id, admin, requestAuditMeta(req))
  }

  @Post(':id/enable')
  @HttpCode(200)
  enable(
    @Param('id', ParseIntPipe) id: number,
    @CurrentAdmin() admin: AdminPrincipal,
    @Req() req: AdminRequestMeta,
  ) {
    return this.userService.enable(id, admin, requestAuditMeta(req))
  }

  @Post(':id/reset-password')
  @HttpCode(200)
  resetPassword(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: ResetAdminPasswordDto,
    @CurrentAdmin() admin: AdminPrincipal,
    @Req() req: AdminRequestMeta,
  ) {
    return this.userService.resetPassword(
      id,
      body.newPassword,
      admin,
      requestAuditMeta(req),
    )
  }
}
