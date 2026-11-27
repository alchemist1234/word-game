import { Type } from 'class-transformer'
import {
  MAX_GRID_SIZE,
  MAX_PATH_CELLS,
} from '../common/validation'
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator'

export class WordApplyCellDto {
  @IsInt()
  @Min(0)
  @Max(MAX_GRID_SIZE - 1)
  row!: number

  @IsInt()
  @Min(0)
  @Max(MAX_GRID_SIZE - 1)
  col!: number
}

export class ApplyWordDto {
  @IsString()
  @Matches(/^[\u4e00-\u9fff]{2,6}$/)
  word!: string

  @IsOptional()
  @IsUUID()
  matchSessionId?: string

  @IsOptional()
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(MAX_PATH_CELLS)
  @ValidateNested({ each: true })
  @Type(() => WordApplyCellDto)
  cells?: WordApplyCellDto[]
}
