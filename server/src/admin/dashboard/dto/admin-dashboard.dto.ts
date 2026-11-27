import { Type } from 'class-transformer'
import { IsIn, IsOptional } from 'class-validator'

export const DASHBOARD_TREND_DAYS = [7, 14, 30] as const

export class AdminDashboardTrendQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsIn(DASHBOARD_TREND_DAYS)
  days?: number
}
