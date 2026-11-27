import { Transform } from 'class-transformer'
import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  Length,
  MaxLength,
} from 'class-validator'
import { AdminPageQueryDto } from '../../common/pagination.dto'

export const SENSITIVE_WORD_CATEGORIES = [
  'abuse',
  'ad',
  'violence',
  'other',
] as const

function toBoolean(value: unknown): unknown {
  if (value === 'true' || value === true) return true
  if (value === 'false' || value === false) return false
  return value
}

export class AdminSensitiveWordQueryDto extends AdminPageQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(32)
  q?: string

  @IsOptional()
  @Transform(({ value }) => toBoolean(value))
  @IsBoolean()
  enabled?: boolean
}

export class CreateSensitiveWordDto {
  @IsString()
  @Length(1, 32)
  word!: string

  @IsIn(SENSITIVE_WORD_CATEGORIES)
  category!: string

  @IsOptional()
  @IsString()
  @MaxLength(255)
  note?: string
}

export class UpdateSensitiveWordDto {
  @IsOptional()
  @IsIn(SENSITIVE_WORD_CATEGORIES)
  category?: string

  @IsOptional()
  @IsString()
  @MaxLength(255)
  note?: string

  @IsOptional()
  @IsBoolean()
  enabled?: boolean
}
