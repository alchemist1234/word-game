import {
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  Length,
  MaxLength,
} from 'class-validator'
import {
  REPORT_REASONS,
  REPORT_TARGET_TYPES,
  TICKET_CATEGORIES,
} from '../support.constants'

export class CreateReportDto {
  @IsIn(REPORT_TARGET_TYPES)
  targetType!: string

  @IsString()
  @Length(1, 64)
  targetId!: string

  @IsIn(REPORT_REASONS)
  reason!: string

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  detail?: string

  @IsOptional()
  @IsObject()
  evidence?: Record<string, unknown>
}

export class CreateTicketDto {
  @IsString()
  @Length(1, 128)
  subject!: string

  @IsIn(TICKET_CATEGORIES)
  category!: string

  @IsString()
  @Length(1, 2000)
  content!: string
}

export class TicketMessageDto {
  @IsString()
  @Length(1, 2000)
  content!: string
}
