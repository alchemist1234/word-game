import { Type } from 'class-transformer'
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
} from 'class-validator'
import { AdminPageQueryDto } from '../../common/pagination.dto'

/** 审计目标类型（技术设计 §6.3） */
export const AUDIT_TARGET_TYPES = [
  'admin_user',
  'word_apply',
  'sensitive_word',
  'dictionary',
  'config',
  'report',
  'ticket',
  'user',
  'mail',
  'announcement',
] as const

export class AdminAuditQueryDto extends AdminPageQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  adminId?: number

  @IsOptional()
  @IsString()
  @MaxLength(64)
  action?: string

  @IsOptional()
  @IsIn(AUDIT_TARGET_TYPES)
  targetType?: string

  @IsOptional()
  @IsString()
  @MaxLength(64)
  targetId?: string

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  dateFrom?: string

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  dateTo?: string
}
