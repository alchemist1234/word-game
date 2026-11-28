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
import { AdminPlayerService } from './admin-player.service'
import {
  AdminPlayerQueryDto,
  CreateUserNoteDto,
  CreateUserRestrictionDto,
  RenamePlayerDto,
  RevokeUserRestrictionDto,
} from './dto/admin-player.dto'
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
export class AdminPlayerController {
  constructor(private readonly service: AdminPlayerService) {}

  @Get()
  @RequirePermission('user.read')
  list(@Query() query: AdminPlayerQueryDto) {
    return this.service.list(query)
  }

  @Get(':id')
  @RequirePermission('user.read')
  detail(@Param('id', ParseIntPipe) id: number) {
    return this.service.getDetail(id)
  }

  @Post(':id/restrictions')
  @HttpCode(200)
  @RequirePermission('user.ban')
  restrict(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: CreateUserRestrictionDto,
    @CurrentAdmin() admin: AdminPrincipal,
    @Req() req: AdminRequestMeta,
  ) {
    return this.service.createRestriction(id, body, admin, requestAuditMeta(req))
  }

  @Post(':id/restrictions/:rid/revoke')
  @HttpCode(200)
  @RequirePermission('user.ban')
  revoke(
    @Param('id', ParseIntPipe) id: number,
    @Param('rid', ParseIntPipe) rid: number,
    @Body() body: RevokeUserRestrictionDto,
    @CurrentAdmin() admin: AdminPrincipal,
    @Req() req: AdminRequestMeta,
  ) {
    return this.service.revokeRestriction(
      id,
      rid,
      body.reason,
      admin,
      requestAuditMeta(req),
    )
  }

  @Patch(':id/nickname')
  @RequirePermission('user.nickname')
  rename(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: RenamePlayerDto,
    @CurrentAdmin() admin: AdminPrincipal,
    @Req() req: AdminRequestMeta,
  ) {
    return this.service.rename(id, body.nickname, admin, requestAuditMeta(req))
  }

  @Post(':id/force-logout')
  @HttpCode(200)
  @RequirePermission('user.force_logout')
  forceLogout(
    @Param('id', ParseIntPipe) id: number,
    @CurrentAdmin() admin: AdminPrincipal,
    @Req() req: AdminRequestMeta,
  ) {
    return this.service.forceLogout(id, admin, requestAuditMeta(req))
  }

  @Post(':id/notes')
  @RequirePermission('user.note')
  addNote(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: CreateUserNoteDto,
    @CurrentAdmin() admin: AdminPrincipal,
    @Req() req: AdminRequestMeta,
  ) {
    return this.service.addNote(id, body, admin, requestAuditMeta(req))
  }
}
