import {
  IsString,
  IsIn,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator'
import { PHONE_PATTERN } from '../../common/validation'

export class LoginDto {
  @IsString()
  @IsIn(['h5', 'wechat_mp'])
  platform!: string

  @ValidateIf((o: LoginDto) => o.phone !== undefined && o.phone !== '')
  @IsString()
  @Matches(PHONE_PATTERN)
  phone?: string

  @IsString()
  @MaxLength(128)
  code!: string // H5: 验证码；微信: wx.login 的 code
}
