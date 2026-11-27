import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator'
import { AdminPageQueryDto } from '../../common/pagination.dto'

export const DICTIONARY_RARITIES = ['common', 'normal', 'rare', 'idiom'] as const

export class AdminDictionaryQueryDto extends AdminPageQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(16)
  q?: string

  @IsOptional()
  @IsIn(DICTIONARY_RARITIES)
  rarity?: string

  @IsOptional()
  @IsString()
  @MaxLength(32)
  tag?: string
}
