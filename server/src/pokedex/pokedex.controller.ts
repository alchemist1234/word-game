import { Controller, Get, Req, UseGuards, Query } from '@nestjs/common'
import { PokedexService } from './pokedex.service'
import { JwtAuthGuard } from '../auth/jwt.guard'
import { GetPokedexQueryDto } from './dto'

@Controller('pokedex')
@UseGuards(JwtAuthGuard)
export class PokedexController {
  constructor(private readonly pokedexService: PokedexService) {}

  @Get()
  get(
    @Req() req: { user: { userId: number } },
    @Query() query: GetPokedexQueryDto,
  ) {
    return this.pokedexService.getPokedex(req.user.userId, query)
  }

  @Get('titles')
  getTitles(@Req() req: { user: { userId: number } }) {
    return this.pokedexService.getTitles(req.user.userId)
  }
}
