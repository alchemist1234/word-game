import { Type } from 'class-transformer'
import {
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator'
import { AdminPageQueryDto } from '../../common/pagination.dto'

export class MailRewardDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  coins?: number

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  diamonds?: number

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  stamina?: number
}

export class CreateMailDto {
  @IsString()
  @Length(1, 128)
  title!: string

  @IsString()
  @Length(1, 5000)
  body!: string

  @IsIn(['all', 'user'])
  audienceType!: 'all' | 'user'

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  userId?: number

  @IsOptional()
  @ValidateNested()
  @Type(() => MailRewardDto)
  reward?: MailRewardDto

  @IsOptional()
  @IsDateString()
  scheduledAt?: string

  @IsOptional()
  @IsDateString()
  expiresAt?: string
}

export class UpdateMailDto {
  @IsOptional()
  @IsString()
  @Length(1, 128)
  title?: string

  @IsOptional()
  @IsString()
  @Length(1, 5000)
  body?: string

  @IsOptional()
  @IsIn(['all', 'user'])
  audienceType?: 'all' | 'user'

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  userId?: number

  @IsOptional()
  @ValidateNested()
  @Type(() => MailRewardDto)
  reward?: MailRewardDto

  @IsOptional()
  @IsDateString()
  scheduledAt?: string

  @IsOptional()
  @IsDateString()
  expiresAt?: string
}

export class AdminMailQueryDto extends AdminPageQueryDto {
  @IsOptional()
  @IsIn(['draft', 'scheduled', 'sent', 'cancelled'])
  status?: string

  @IsOptional()
  @IsString()
  @MaxLength(128)
  q?: string
}
