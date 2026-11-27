import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  UseFilters,
  UseGuards,
} from '@nestjs/common'
import { AdminAuthService } from './admin-auth.service'
import { AdminLoginDto, ChangeAdminPasswordDto } from './dto/admin-auth.dto'
import { AdminJwtGuard } from '../common/admin-jwt.guard'
import { AdminExceptionFilter } from '../common/admin-exception.filter'
import { CurrentAdmin } from '../common/current-admin.decorator'
import { requestAuditMeta } from '../common/request-meta'
import type { AdminPrincipal, AdminRequestMeta } from '../common/admin-principal'

@Controller('admin/auth')
@UseFilters(AdminExceptionFilter)
export class AdminAuthController {
  constructor(private readonly authService: AdminAuthService) {}

  /** 公开接口：仅受登录限流保护（限流在 service 内实现） */
  @Post('login')
  @HttpCode(200)
  login(@Body() body: AdminLoginDto, @Req() req: AdminRequestMeta) {
    return this.authService.login(body.username, body.password, requestAuditMeta(req))
  }

  @Get('me')
  @UseGuards(AdminJwtGuard)
  me(@CurrentAdmin() admin: AdminPrincipal) {
    return this.authService.me(admin.id)
  }

  @Post('change-password')
  @HttpCode(200)
  @UseGuards(AdminJwtGuard)
  changePassword(
    @Body() body: ChangeAdminPasswordDto,
    @CurrentAdmin() admin: AdminPrincipal,
    @Req() req: AdminRequestMeta,
  ) {
    return this.authService.changePassword(
      admin.id,
      body.oldPassword,
      body.newPassword,
      requestAuditMeta(req),
    )
  }

  /** 首版无服务端会话状态：前端清除 token 即可 */
  @Post('logout')
  @HttpCode(200)
  @UseGuards(AdminJwtGuard)
  logout(): { ok: true } {
    return { ok: true }
  }
}
