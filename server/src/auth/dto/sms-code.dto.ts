import { IsString, Matches } from 'class-validator'
import { PHONE_PATTERN } from '../../common/validation'

export class SendSmsCodeDto {
  @IsString()
  @Matches(PHONE_PATTERN)
  phone!: string
}
