import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  MaxLength,
  NotEquals,
} from 'class-validator'
import { AdminPageQueryDto } from '../../common/pagination.dto'

export const LEDGER_CURRENCIES = ['coins', 'diamonds', 'stamina'] as const

export class AdjustEconomyDto {
  @IsIn(LEDGER_CURRENCIES)
  currency!: 'coins' | 'diamonds' | 'stamina'

  @IsInt()
  @NotEquals(0)
  delta!: number

  @IsString()
  @Length(1, 255)
  reason!: string

  /** 客户端生成，重试时不会重复入账 */
  @IsOptional()
  @IsString()
  @Length(8, 128)
  idempotencyKey?: string
}

export class EconomyLedgerQueryDto extends AdminPageQueryDto {
  @IsOptional()
  @IsIn(LEDGER_CURRENCIES)
  currency?: string
}

export class RejectAdjustmentDto {
  @IsOptional()
  @IsString()
  @MaxLength(255)
  note?: string
}
