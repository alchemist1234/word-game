import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common'
import { SupportService } from './support.service'
import { CreateReportDto, CreateTicketDto, TicketMessageDto } from './dto/support.dto'
import { JwtAuthGuard } from '../auth/jwt.guard'
import { RateLimit } from '../common/rate-limit.decorator'

type AuthedRequest = { user: { userId: number } }

@Controller('reports')
@UseGuards(JwtAuthGuard)
export class ReportController {
  constructor(private readonly supportService: SupportService) {}

  @Get('mine')
  mine(@Req() req: AuthedRequest) {
    return this.supportService.mineReports(req.user.userId)
  }

  @Post()
  @RateLimit({ limit: 5, windowSec: 60 })
  create(@Body() body: CreateReportDto, @Req() req: AuthedRequest) {
    return this.supportService.createReport(req.user.userId, body)
  }
}

@Controller('support/tickets')
@UseGuards(JwtAuthGuard)
export class SupportTicketController {
  constructor(private readonly supportService: SupportService) {}

  @Get()
  list(@Req() req: AuthedRequest) {
    return this.supportService.mineTickets(req.user.userId)
  }

  @Get(':id')
  detail(@Param('id', ParseIntPipe) id: number, @Req() req: AuthedRequest) {
    return this.supportService.getTicket(req.user.userId, id)
  }

  @Post()
  @RateLimit({ limit: 5, windowSec: 60 })
  create(@Body() body: CreateTicketDto, @Req() req: AuthedRequest) {
    return this.supportService.createTicket(req.user.userId, body)
  }

  @Post(':id/messages')
  @RateLimit({ limit: 10, windowSec: 60 })
  reply(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: TicketMessageDto,
    @Req() req: AuthedRequest,
  ) {
    return this.supportService.addUserMessage(req.user.userId, id, body)
  }
}
