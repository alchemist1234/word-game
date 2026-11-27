import { Controller, Get, Req, UseGuards } from '@nestjs/common'
import { JwtAuthGuard } from '../auth/jwt.guard'
import { AchievementService } from './achievement.service'

@Controller('achievements')
@UseGuards(JwtAuthGuard)
export class AchievementController {
  constructor(private readonly service: AchievementService) {}

  @Get()
  list(@Req() req: { user: { userId: number } }) {
    return this.service.list(req.user.userId).then((list) => ({ list }))
  }

}
