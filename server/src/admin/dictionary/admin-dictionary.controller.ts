import {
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
import { AdminDictionaryService } from './admin-dictionary.service'
import { AdminDictionaryQueryDto } from './dto/admin-dictionary.dto'
import { AdminJwtGuard } from '../common/admin-jwt.guard'
import {
  AdminPermissionsGuard,
  RequirePermission,
} from '../common/admin-permissions.guard'
import { AdminExceptionFilter } from '../common/admin-exception.filter'
import { CurrentAdmin } from '../common/current-admin.decorator'
import { requestAuditMeta } from '../common/request-meta'
import type { AdminPrincipal, AdminRequestMeta } from '../common/admin-principal'

@Controller('admin/dictionary')
@UseGuards(AdminJwtGuard, AdminPermissionsGuard)
@UseFilters(AdminExceptionFilter)
export class AdminDictionaryController {
  constructor(private readonly service: AdminDictionaryService) {}

  @Get()
  @RequirePermission('dictionary.read')
  list(@Query() query: AdminDictionaryQueryDto) {
    return this.service.list(query)
  }

  @Post('refresh')
  @HttpCode(200)
  @RequirePermission('dictionary.refresh')
  refresh(
    @CurrentAdmin() admin: AdminPrincipal,
    @Req() req: AdminRequestMeta,
  ) {
    return this.service.refresh(admin, requestAuditMeta(req))
  }

  @Get(':word')
  @RequirePermission('dictionary.read')
  detail(@Param('word') word: string) {
    return this.service.detail(word)
  }
}
