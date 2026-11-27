import { IsUUID } from 'class-validator'
import { MatchSessionIdDto } from '../common/dto/match-session-id.dto'

export class CreateChallengeDto extends MatchSessionIdDto {}

export class ChallengeIdDto {
  @IsUUID()
  id!: string
}

export class SubmitChallengeDto extends MatchSessionIdDto {}
