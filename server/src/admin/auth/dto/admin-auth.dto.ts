import { IsString, Length, Matches, MaxLength, MinLength } from 'class-validator'
import {
  ADMIN_PASSWORD_MESSAGE,
  ADMIN_PASSWORD_RULE,
} from '../admin-password.service'

export class AdminLoginDto {
  @IsString()
  @Length(1, 32)
  username!: string

  @IsString()
  @Length(1, 64)
  password!: string
}

export class ChangeAdminPasswordDto {
  @IsString()
  @Length(1, 64)
  oldPassword!: string

  @IsString()
  @MinLength(10)
  @MaxLength(64)
  @Matches(ADMIN_PASSWORD_RULE, { message: ADMIN_PASSWORD_MESSAGE })
  newPassword!: string
}
