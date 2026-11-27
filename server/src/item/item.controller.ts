import { Controller, Get, Post, Body, Req, Query, UseGuards } from '@nestjs/common'
import { JwtAuthGuard } from '../auth/jwt.guard'
import { ItemService } from './item.service'
import { BuyItemDto, UseItemDto } from './dto'
import { RateLimit } from '../common/rate-limit.decorator'

@Controller()
@UseGuards(JwtAuthGuard)
export class ItemController {
  constructor(private readonly itemService: ItemService) {}

  @Get('items')
  getItems(@Query('mode') mode?: string, @Query('bossOnly') bossOnly?: string) {
    const items = this.itemService.getItems().filter((item) => {
      if (mode && !item.allowedModes.includes(mode)) return false
      if (bossOnly === 'true' && !item.bossOnly) return false
      if (bossOnly === 'false' && item.bossOnly) return false
      return true
    })
    return { items }
  }

  @Get('inventory')
  getInventory(@Req() req: { user: { userId: number } }) {
    return this.itemService.getInventory(req.user.userId).then((items) => ({ items }))
  }

  @Post('item/use')
  @RateLimit({ limit: 30, windowSec: 60 })
  useItem(
    @Body() dto: UseItemDto,
    @Req() req: { user: { userId: number } },
  ) {
    return this.itemService.useItem(req.user.userId, dto.matchSessionId, dto.itemId)
  }

  @Post('shop/buy')
  @RateLimit({ limit: 20, windowSec: 60 })
  buy(
    @Body() dto: BuyItemDto,
    @Req() req: { user: { userId: number } },
  ) {
    return this.itemService.purchase(req.user.userId, dto.itemId, dto.quantity ?? 1)
  }
}
