import { IsString, Matches, MaxLength } from 'class-validator'
import {
  LEVEL_ID_PATTERN,
  MAX_LEVEL_ID_LENGTH,
} from '../common/validation'
import { MatchSessionIdDto } from '../common/dto/match-session-id.dto'

export class StartLevelDto {
  @IsString()
  @MaxLength(MAX_LEVEL_ID_LENGTH)
  @Matches(LEVEL_ID_PATTERN)
  levelId!: string
}

export class SubmitLevelDto extends MatchSessionIdDto {}
