import { IsUUID } from 'class-validator'

export class MatchSessionIdDto {
  @IsUUID()
  matchSessionId!: string
}
