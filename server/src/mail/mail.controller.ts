import { Controller, Get, Param, ParseIntPipe, Post, Req, UseGuards } from '@nestjs/common'
import { MailService } from './mail.service'
import { JwtAuthGuard } from '../auth/jwt.guard'

type AuthedRequest = { user: { userId: number } }

@Controller('mail')
@UseGuards(JwtAuthGuard)
export class MailController {
  constructor(private readonly mailService: MailService) {}

  @Get()
  list(@Req() req: AuthedRequest) {
    return this.mailService.listMine(req.user.userId)
  }

  @Get(':id')
  detail(@Param('id', ParseIntPipe) id: number, @Req() req: AuthedRequest) {
    return this.mailService.getDetail(req.user.userId, id)
  }

  @Post(':id/claim')
  claim(@Param('id', ParseIntPipe) id: number, @Req() req: AuthedRequest) {
    return this.mailService.claim(req.user.userId, id)
  }
}
