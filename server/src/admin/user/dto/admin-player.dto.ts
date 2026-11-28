import { Type } from 'class-transformer'
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Max,
  MaxLength,
  Min,
} from 'class-validator'
import { AdminPageQueryDto } from '../../common/pagination.dto'

export class AdminPlayerQueryDto extends AdminPageQueryDto {
  /** 用户 ID / 手机号（精确） / 昵称（模糊） */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  q?: string

  @IsOptional()
  @IsIn(['active', 'banned'])
  status?: string
}

export class CreateUserRestrictionDto {
  @IsIn(['ban', 'login_block'])
  type!: 'ban' | 'login_block'

  @IsString()
  @Length(1, 255)
  reason!: string

  /** 不传 = 永久；最大 1 年 */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(8760)
  durationHours?: number
}

export class RevokeUserRestrictionDto {
  @IsOptional()
  @IsString()
  @MaxLength(255)
  reason?: string
}

export class RenamePlayerDto {
  @IsString()
  @Length(1, 32)
  nickname!: string
}

export class CreateUserNoteDto {
  @IsString()
  @Length(1, 1000)
  content!: string
}
