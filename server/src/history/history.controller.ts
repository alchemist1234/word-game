import {
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Req,
  UseGuards,
} from '@nestjs/common'
import { JwtAuthGuard } from '../auth/jwt.guard'
import { HistoryService } from './history.service'

@Controller('history')
@UseGuards(JwtAuthGuard)
export class HistoryController {
  constructor(private readonly historyService: HistoryService) {}

  @Get()
  list(@Req() req: { user: { userId: number } }) {
    return this.historyService.list(req.user.userId)
  }

  @Get(':id')
  detail(
    @Req() req: { user: { userId: number } },
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.historyService.getDetail(req.user.userId, String(id))
  }
}
