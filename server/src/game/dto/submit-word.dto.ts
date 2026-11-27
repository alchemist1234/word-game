import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator'
import { Type } from 'class-transformer'
import {
  MAX_GRID_SIZE,
  MAX_PATH_CELLS,
  MAX_WORD_LENGTH,
  MIN_WORD_LENGTH,
} from '../../common/validation'

export class CellPosDto {
  @IsInt()
  @Min(0)
  @Max(MAX_GRID_SIZE - 1)
  row!: number

  @IsInt()
  @Min(0)
  @Max(MAX_GRID_SIZE - 1)
  col!: number
}

export class SubmitWordDto {
  @IsUUID()
  matchSessionId!: string

  @IsString()
  @MinLength(MIN_WORD_LENGTH)
  @MaxLength(MAX_WORD_LENGTH)
  word!: string

  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(MAX_PATH_CELLS)
  @ValidateNested({ each: true })
  @Type(() => CellPosDto)
  cells!: CellPosDto[]
}
