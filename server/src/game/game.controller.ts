import {
  Controller,
  Get,
  Post,
  Body,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common'
import { GameService } from './game.service'
import { JwtAuthGuard } from '../auth/jwt.guard'
import { GetGridDto } from './dto/get-grid.dto'
import { SubmitWordDto } from './dto/submit-word.dto'
import { EndGameDto } from './dto/end-game.dto'
import { RateLimit } from '../common/rate-limit.decorator'

@Controller('game')
@UseGuards(JwtAuthGuard)
export class GameController {
  constructor(private readonly gameService: GameService) {}

  @Get('grid')
  @RateLimit({ limit: 30, windowSec: 60 })
  getGrid(
    @Query() dto: GetGridDto,
    @Req() req: { user: { userId: number } },
  ) {
    return this.gameService.getGrid(dto.difficulty ?? 'standard', req.user.userId)
  }

  @Post('word')
  @RateLimit({ limit: 300, windowSec: 60 })
  submitWord(
    @Body() dto: SubmitWordDto,
    @Req() req: { user: { userId: number } },
  ) {
    return this.gameService.submitWord(
      req.user.userId,
      dto.matchSessionId,
      dto.word,
      dto.cells,
    )
  }

  @Post('end')
  @RateLimit({ limit: 30, windowSec: 60 })
  endGame(
    @Body() dto: EndGameDto,
    @Req() req: { user: { userId: number } },
  ) {
    return this.gameService.endGame(req.user.userId, dto.matchSessionId)
  }
}
