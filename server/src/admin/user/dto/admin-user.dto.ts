import { Type } from 'class-transformer'
import {
  IsIn,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator'
import { AdminPageQueryDto } from '../../common/pagination.dto'
import { ADMIN_ROLES } from '../../common/admin-principal'
import {
  ADMIN_PASSWORD_MESSAGE,
  ADMIN_PASSWORD_RULE,
} from '../../auth/admin-password.service'

export const ADMIN_USERNAME_RULE = /^[A-Za-z0-9_.-]{3,32}$/
export const ADMIN_USERNAME_MESSAGE =
  '登录名需 3-32 位，仅限字母、数字、下划线、点和横线'

export class AdminUserListQueryDto extends AdminPageQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(32)
  q?: string

  @IsOptional()
  @IsIn(ADMIN_ROLES)
  role?: string

  @IsOptional()
  @IsIn(['active', 'disabled'])
  status?: string
}

export class CreateAdminUserDto {
  @IsString()
  @Matches(ADMIN_USERNAME_RULE, { message: ADMIN_USERNAME_MESSAGE })
  username!: string

  @IsString()
  @MinLength(10)
  @MaxLength(64)
  @Matches(ADMIN_PASSWORD_RULE, { message: ADMIN_PASSWORD_MESSAGE })
  password!: string

  @IsIn(ADMIN_ROLES)
  role!: string

  @IsString()
  @Length(1, 64)
  displayName!: string
}

export class UpdateAdminUserDto {
  @IsOptional()
  @IsString()
  @Length(1, 64)
  displayName?: string

  @IsOptional()
  @IsIn(ADMIN_ROLES)
  role?: string
}

export class ResetAdminPasswordDto {
  @IsString()
  @MinLength(10)
  @MaxLength(64)
  @Matches(ADMIN_PASSWORD_RULE, { message: ADMIN_PASSWORD_MESSAGE })
  newPassword!: string
}

export class AdminUserQueryByRoleDto {
  @IsOptional()
  @Type(() => Number)
  page?: number
}
