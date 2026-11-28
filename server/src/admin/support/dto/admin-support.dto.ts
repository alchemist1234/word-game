import { IsBoolean, IsIn, IsOptional, IsString, Length, MaxLength } from 'class-validator'
import { AdminPageQueryDto } from '../../common/pagination.dto'
import {
  REPORT_RESOLVE_STATUSES,
  REPORT_STATUSES,
  REPORT_TARGET_TYPES,
  SUPPORT_PRIORITIES,
  TICKET_CATEGORIES,
  TICKET_STATUSES,
} from '../../../support/support.constants'

export class AdminReportQueryDto extends AdminPageQueryDto {
  @IsOptional()
  @IsIn(REPORT_STATUSES)
  status?: string

  @IsOptional()
  @IsIn(REPORT_TARGET_TYPES)
  targetType?: string

  @IsOptional()
  @IsIn(SUPPORT_PRIORITIES)
  priority?: string

  @IsOptional()
  @IsString()
  @MaxLength(64)
  q?: string
}

export class ResolveReportDto {
  @IsIn(REPORT_RESOLVE_STATUSES)
  status!: 'resolved' | 'rejected'

  @IsOptional()
  @IsString()
  @MaxLength(255)
  note?: string
}

export class AdminTicketQueryDto extends AdminPageQueryDto {
  @IsOptional()
  @IsIn(TICKET_STATUSES)
  status?: string

  @IsOptional()
  @IsIn(TICKET_CATEGORIES)
  category?: string

  @IsOptional()
  @IsIn(SUPPORT_PRIORITIES)
  priority?: string

  @IsOptional()
  @IsString()
  @MaxLength(128)
  q?: string
}

export class AdminTicketReplyDto {
  @IsString()
  @Length(1, 2000)
  content!: string

  @IsOptional()
  @IsBoolean()
  internal?: boolean
}

export class AdminTicketStatusDto {
  @IsIn(TICKET_STATUSES)
  status!: string
}
