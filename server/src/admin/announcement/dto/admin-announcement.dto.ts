import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsIn,
  IsOptional,
  IsString,
  Length,
  MaxLength,
} from 'class-validator'
import { AdminPageQueryDto } from '../../common/pagination.dto'

export class CreateAnnouncementDto {
  @IsString()
  @Length(1, 128)
  title!: string

  @IsString()
  @Length(1, 5000)
  body!: string

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(32, { each: true })
  platforms?: string[]

  @IsOptional()
  @IsDateString()
  startAt?: string

  @IsOptional()
  @IsDateString()
  endAt?: string
}

export class UpdateAnnouncementDto {
  @IsOptional()
  @IsString()
  @Length(1, 128)
  title?: string

  @IsOptional()
  @IsString()
  @Length(1, 5000)
  body?: string

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(32, { each: true })
  platforms?: string[]

  @IsOptional()
  @IsDateString()
  startAt?: string

  @IsOptional()
  @IsDateString()
  endAt?: string
}

export class AdminAnnouncementQueryDto extends AdminPageQueryDto {
  @IsOptional()
  @IsIn(['draft', 'published', 'archived'])
  status?: string
}
