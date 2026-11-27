import { Type } from 'class-transformer'
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator'
import { MAX_PAGE_SIZE, RARITY_VALUES } from './constants'

export class GetPokedexQueryDto {
  @IsOptional()
  @IsIn(['rarity', 'length', 'tag'])
  groupBy?: string

  @IsOptional()
  @IsIn([...RARITY_VALUES])
  rarity?: string

  @IsOptional()
  @IsString()
  @MaxLength(16)
  tag?: string

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE_SIZE)
  pageSize?: number
}
