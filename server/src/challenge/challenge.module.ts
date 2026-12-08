import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { ChallengeEntity } from './challenge.entity'
import { ChallengeAttemptEntity } from './challenge-attempt.entity'
import { ChallengeService } from './challenge.service'
import { ChallengeController } from './challenge.controller'
import { GameModule } from '../game/game.module'
import { AuthModule } from '../auth/auth.module'
import { UserEntity } from '../user/user.entity'
import { AchievementModule } from '../achievement/achievement.module'
import { HistoryModule } from '../history/history.module'

@Module({
  imports: [
    GameModule,
    AuthModule,
    AchievementModule,
    HistoryModule,
    TypeOrmModule.forFeature([ChallengeEntity, ChallengeAttemptEntity, UserEntity]),
  ],
  controllers: [ChallengeController],
  providers: [ChallengeService],
  exports: [ChallengeService],
})
export class ChallengeModule {}
