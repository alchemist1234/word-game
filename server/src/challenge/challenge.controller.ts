import { Controller, Post, Get, Body, Param, ParseUUIDPipe, Req, UseGuards } from '@nestjs/common'
import { JwtAuthGuard } from '../auth/jwt.guard'
import { ChallengeService } from './challenge.service'
import { CreateChallengeDto, SubmitChallengeDto } from './dto'
import { RateLimit } from '../common/rate-limit.decorator'

@Controller('challenge')
@UseGuards(JwtAuthGuard)
export class ChallengeController {
  constructor(private readonly challengeService: ChallengeService) {}

  @Post('create')
  @RateLimit({ limit: 10, windowSec: 60 })
  create(@Req() req: { user: { userId: number } }, @Body() dto: CreateChallengeDto) {
    return this.challengeService.create(req.user.userId, dto.matchSessionId)
  }

  @Get('mine')
  mine(@Req() req: { user: { userId: number } }) {
    return this.challengeService.mine(req.user.userId)
  }

  @Get(':id')
  getDetail(@Param('id', new ParseUUIDPipe()) id: string, @Req() req: { user: { userId: number } }) {
    return this.challengeService.getDetail(id, req.user.userId)
  }

  @Post(':id/start')
  @RateLimit({ limit: 30, windowSec: 60 })
  start(@Param('id', new ParseUUIDPipe()) id: string, @Req() req: { user: { userId: number } }) {
    return this.challengeService.start(id, req.user.userId)
  }

  @Post(':id/submit')
  @RateLimit({ limit: 30, windowSec: 60 })
  submit(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: { user: { userId: number } },
    @Body() dto: SubmitChallengeDto,
  ) {
    return this.challengeService.submit(id, req.user.userId, dto.matchSessionId)
  }
}
