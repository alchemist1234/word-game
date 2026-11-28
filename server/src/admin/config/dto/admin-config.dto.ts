import { IsDefined, IsOptional, IsString, MaxLength } from 'class-validator'

export class UpdateConfigDraftDto {
  /** JSON 对象或数组；具体结构由命名空间校验器负责 */
  @IsDefined()
  payload!: unknown

  @IsOptional()
  @IsString()
  @MaxLength(255)
  note?: string
}

export class ConfigNoteDto {
  @IsOptional()
  @IsString()
  @MaxLength(255)
  note?: string
}
