import {
  Controller,
  Get,
  Post,
  Body,
  Req,
  UseGuards,
} from '@nestjs/common'
import { LevelService } from './level.service'
import { JwtAuthGuard } from '../auth/jwt.guard'
import { StartLevelDto, SubmitLevelDto } from './dto'

@Controller('level')
@UseGuards(JwtAuthGuard)
export class LevelController {
  constructor(private readonly levelService: LevelService) {}

  @Get('chapters')
  chapters(@Req() req: { user: { userId: number } }) {
    return this.levelService.getChapters(req.user.userId)
  }

  @Post('start')
  start(
    @Body() dto: StartLevelDto,
    @Req() req: { user: { userId: number } },
  ) {
    return this.levelService.startLevel(req.user.userId, dto.levelId)
  }

  @Post('submit')
  submit(
    @Body() dto: SubmitLevelDto,
    @Req() req: { user: { userId: number } },
  ) {
    return this.levelService.submitLevel(req.user.userId, dto.matchSessionId)
  }
}
