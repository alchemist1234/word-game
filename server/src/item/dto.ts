import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator'
import {
  MAX_ITEM_ID_LENGTH,
  MAX_PURCHASE_QTY,
} from '../common/validation'
import { MatchSessionIdDto } from '../common/dto/match-session-id.dto'

export class UseItemDto extends MatchSessionIdDto {
  @IsString()
  @MaxLength(MAX_ITEM_ID_LENGTH)
  itemId!: string
}

export class BuyItemDto {
  @IsString()
  @MaxLength(MAX_ITEM_ID_LENGTH)
  itemId!: string

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(MAX_PURCHASE_QTY)
  quantity?: number
}
