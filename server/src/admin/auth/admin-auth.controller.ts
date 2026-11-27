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
import {
  AdminLoginDto,
  ChangeAdminPasswordDto,
  DisableMfaDto,
  EnableMfaDto,
  RegenerateRecoveryCodesDto,
  VerifyMfaLoginDto,
} from './dto/admin-auth.dto'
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

  /** 公开接口：MFA 第二步（票据 5 分钟有效） */
  @Post('mfa/verify')
  @HttpCode(200)
  verifyMfa(@Body() body: VerifyMfaLoginDto, @Req() req: AdminRequestMeta) {
    return this.authService.verifyMfaLogin(
      body.mfaTicket,
      body.code,
      requestAuditMeta(req),
    )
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

  @Get('mfa')
  @UseGuards(AdminJwtGuard)
  mfaStatus(@CurrentAdmin() admin: AdminPrincipal) {
    return this.authService.mfaStatus(admin)
  }

  @Post('mfa/setup')
  @HttpCode(200)
  @UseGuards(AdminJwtGuard)
  beginMfaSetup(
    @CurrentAdmin() admin: AdminPrincipal,
    @Req() req: AdminRequestMeta,
  ) {
    return this.authService.beginMfaSetup(admin, requestAuditMeta(req))
  }

  @Post('mfa/enable')
  @HttpCode(200)
  @UseGuards(AdminJwtGuard)
  enableMfa(
    @Body() body: EnableMfaDto,
    @CurrentAdmin() admin: AdminPrincipal,
    @Req() req: AdminRequestMeta,
  ) {
    return this.authService.enableMfa(
      admin,
      body.password,
      body.code,
      requestAuditMeta(req),
    )
  }

  @Post('mfa/disable')
  @HttpCode(200)
  @UseGuards(AdminJwtGuard)
  disableMfa(
    @Body() body: DisableMfaDto,
    @CurrentAdmin() admin: AdminPrincipal,
    @Req() req: AdminRequestMeta,
  ) {
    return this.authService.disableMfa(
      admin,
      body.password,
      body.code,
      requestAuditMeta(req),
    )
  }

  @Post('mfa/recovery-codes')
  @HttpCode(200)
  @UseGuards(AdminJwtGuard)
  regenerateRecoveryCodes(
    @Body() body: RegenerateRecoveryCodesDto,
    @CurrentAdmin() admin: AdminPrincipal,
    @Req() req: AdminRequestMeta,
  ) {
    return this.authService.regenerateRecoveryCodes(
      admin,
      body.password,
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
