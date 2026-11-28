import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Req,
  UseFilters,
  UseGuards,
} from '@nestjs/common'
import { AdminConfigService } from './admin-config.service'
import { ConfigNoteDto, UpdateConfigDraftDto } from './dto/admin-config.dto'
import { AdminJwtGuard } from '../common/admin-jwt.guard'
import {
  AdminPermissionsGuard,
  RequirePermission,
} from '../common/admin-permissions.guard'
import { AdminExceptionFilter } from '../common/admin-exception.filter'
import { CurrentAdmin } from '../common/current-admin.decorator'
import { requestAuditMeta } from '../common/request-meta'
import type { AdminPrincipal, AdminRequestMeta } from '../common/admin-principal'

@Controller('admin/configs')
@UseGuards(AdminJwtGuard, AdminPermissionsGuard)
@UseFilters(AdminExceptionFilter)
export class AdminConfigController {
  constructor(private readonly service: AdminConfigService) {}

  @Get()
  @RequirePermission('config.read')
  listNamespaces() {
    return this.service.listNamespaces()
  }

  @Get(':namespace')
  @RequirePermission('config.read')
  listVersions(@Param('namespace') namespace: string) {
    return this.service.listVersions(namespace)
  }

  @Get(':namespace/versions/:version')
  @RequirePermission('config.read')
  getVersion(
    @Param('namespace') namespace: string,
    @Param('version', ParseIntPipe) version: number,
  ) {
    return this.service.getVersion(namespace, version)
  }

  @Post(':namespace/drafts')
  @HttpCode(201)
  @RequirePermission('config.edit')
  createDraft(
    @Param('namespace') namespace: string,
    @CurrentAdmin() admin: AdminPrincipal,
    @Req() req: AdminRequestMeta,
  ) {
    return this.service.createDraft(namespace, admin, requestAuditMeta(req))
  }

  @Patch(':namespace/versions/:version')
  @RequirePermission('config.edit')
  updateDraft(
    @Param('namespace') namespace: string,
    @Param('version', ParseIntPipe) version: number,
    @Body() body: UpdateConfigDraftDto,
    @CurrentAdmin() admin: AdminPrincipal,
    @Req() req: AdminRequestMeta,
  ) {
    return this.service.updateDraft(
      namespace,
      version,
      body,
      admin,
      requestAuditMeta(req),
    )
  }

  @Post(':namespace/versions/:version/validate')
  @HttpCode(200)
  @RequirePermission('config.edit')
  validate(
    @Param('namespace') namespace: string,
    @Param('version', ParseIntPipe) version: number,
  ) {
    return this.service.validateVersion(namespace, version)
  }

  @Post(':namespace/versions/:version/publish')
  @HttpCode(200)
  @RequirePermission('config.publish')
  publish(
    @Param('namespace') namespace: string,
    @Param('version', ParseIntPipe) version: number,
    @Body() body: ConfigNoteDto,
    @CurrentAdmin() admin: AdminPrincipal,
    @Req() req: AdminRequestMeta,
  ) {
    return this.service.publish(
      namespace,
      version,
      body,
      admin,
      requestAuditMeta(req),
    )
  }

  @Post(':namespace/versions/:version/rollback')
  @HttpCode(200)
  @RequirePermission('config.rollback')
  rollback(
    @Param('namespace') namespace: string,
    @Param('version', ParseIntPipe) version: number,
    @Body() body: ConfigNoteDto,
    @CurrentAdmin() admin: AdminPrincipal,
    @Req() req: AdminRequestMeta,
  ) {
    return this.service.rollback(
      namespace,
      version,
      body,
      admin,
      requestAuditMeta(req),
    )
  }

  @Post(':namespace/versions/:version/archive')
  @HttpCode(200)
  @RequirePermission('config.edit')
  archive(
    @Param('namespace') namespace: string,
    @Param('version', ParseIntPipe) version: number,
    @CurrentAdmin() admin: AdminPrincipal,
    @Req() req: AdminRequestMeta,
  ) {
    return this.service.archiveDraft(
      namespace,
      version,
      admin,
      requestAuditMeta(req),
    )
  }
}
