import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  UseFilters,
  UseGuards,
} from '@nestjs/common'
import { AdminWordApplyService } from './admin-word-apply.service'
import {
  AdminWordApplyQueryDto,
  ApproveWordApplyDto,
  RejectWordApplyDto,
} from './dto/admin-word-apply.dto'
import { AdminJwtGuard } from '../common/admin-jwt.guard'
import {
  AdminPermissionsGuard,
  RequirePermission,
} from '../common/admin-permissions.guard'
import { AdminExceptionFilter } from '../common/admin-exception.filter'
import { CurrentAdmin } from '../common/current-admin.decorator'
import { requestAuditMeta } from '../common/request-meta'
import type { AdminPrincipal, AdminRequestMeta } from '../common/admin-principal'

@Controller('admin/word-applies')
@UseGuards(AdminJwtGuard, AdminPermissionsGuard)
@UseFilters(AdminExceptionFilter)
export class AdminWordApplyController {
  constructor(private readonly service: AdminWordApplyService) {}

  @Get()
  @RequirePermission('word_apply.read')
  list(@Query() query: AdminWordApplyQueryDto) {
    return this.service.list(query)
  }

  @Get(':word')
  @RequirePermission('word_apply.read')
  detail(@Param('word') word: string) {
    return this.service.detail(word)
  }

  @Post(':word/approve')
  @HttpCode(200)
  @RequirePermission('word_apply.review')
  approve(
    @Param('word') word: string,
    @Body() body: ApproveWordApplyDto,
    @CurrentAdmin() admin: AdminPrincipal,
    @Req() req: AdminRequestMeta,
  ) {
    return this.service.approve(word, body.note, admin, requestAuditMeta(req))
  }

  @Post(':word/reject')
  @HttpCode(200)
  @RequirePermission('word_apply.review')
  reject(
    @Param('word') word: string,
    @Body() body: RejectWordApplyDto,
    @CurrentAdmin() admin: AdminPrincipal,
    @Req() req: AdminRequestMeta,
  ) {
    return this.service.reject(word, body.note, admin, requestAuditMeta(req))
  }
}
