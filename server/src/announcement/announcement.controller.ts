import { Controller, Get, Query } from '@nestjs/common'
import { AnnouncementService } from './announcement.service'

@Controller('announcements')
export class AnnouncementController {
  constructor(private readonly service: AnnouncementService) {}

  @Get()
  active(@Query('platform') platform?: string) {
    return this.service.active(platform)
  }
}
