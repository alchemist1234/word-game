import {
  IsIn,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
} from 'class-validator'
import { AdminPageQueryDto } from '../../common/pagination.dto'

export const WORD_APPLY_STATUSES = [
  'pending',
  'auto_merged',
  'approved',
  'rejected',
] as const

export type WordApplyStatus = (typeof WORD_APPLY_STATUSES)[number]

export class AdminWordApplyQueryDto extends AdminPageQueryDto {
  @IsOptional()
  @IsIn(WORD_APPLY_STATUSES)
  status?: string

  @IsOptional()
  @IsString()
  @MaxLength(16)
  q?: string

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  dateFrom?: string

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  dateTo?: string
}

export class ApproveWordApplyDto {
  @IsOptional()
  @IsString()
  @MaxLength(255)
  note?: string
}

export class RejectWordApplyDto {
  @IsString()
  @Length(1, 255)
  note!: string
}
