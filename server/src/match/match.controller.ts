import { Controller, Post, Get, Delete, Req, UseGuards, Body, Query } from '@nestjs/common'
import { MatchService } from './match.service'
import { JwtAuthGuard } from '../auth/jwt.guard'
import { RateLimit } from '../common/rate-limit.decorator'

@Controller('match')
@UseGuards(JwtAuthGuard)
export class MatchController {
  constructor(private readonly matchService: MatchService) {}

  @Post('queue')
  @RateLimit({ limit: 10, windowSec: 60 })
  queue(@Req() req: { user: { userId: number } }, @Body() body?: { size?: number; mode?: string }) {
    const size = body?.size === 4 ? 4 : 2
    const mode = body?.mode ?? 'casual'
    return this.matchService.queue(req.user.userId, { size, mode })
  }

  @Get('queue')
  @RateLimit({ limit: 120, windowSec: 60 })
  queueStatus(
    @Req() req: { user: { userId: number } },
    @Query('size') sizeQuery?: string,
    @Query('mode') mode?: string,
  ) {
    const size = sizeQuery === '4' ? 4 : 2
    return this.matchService.queueStatus(req.user.userId, { size, mode })
  }

  @Delete('queue')
  @RateLimit({ limit: 10, windowSec: 60 })
  cancel(@Req() req: { user: { userId: number } }, @Query('size') sizeQuery?: string) {
    const size = sizeQuery === '4' ? 4 : undefined
    if (size === 4) return this.matchService.cancelQueue4p(req.user.userId)
    // cancel both to be safe
    return this.matchService.cancelQueue(req.user.userId).then(async (r) => {
      await this.matchService.cancelQueue4p(req.user.userId)
      return r
    })
  }

  @Post('abandon')
  @RateLimit({ limit: 10, windowSec: 60 })
  async abandon(@Req() req: { user: { userId: number } }) {
    await this.matchService.abandon(req.user.userId)
    return { ok: true }
  }
}
