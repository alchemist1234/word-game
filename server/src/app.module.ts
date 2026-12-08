import { Module } from '@nestjs/common'
import { APP_GUARD } from '@nestjs/core'
import { join } from 'path'
import { TypeOrmModule } from '@nestjs/typeorm'
import { ScheduleModule } from '@nestjs/schedule'
import { config } from './common/config'
import { RedisModule } from './common/redis.module'
import { DictionaryModule } from './dictionary/dictionary.module'
import { GridPoolModule } from './grid-pool/grid-pool.module'
import { GameModule } from './game/game.module'
import { AuthModule } from './auth/auth.module'
import { LevelModule } from './level/level.module'
import { PokedexModule } from './pokedex/pokedex.module'
import { MatchModule } from './match/match.module'
import { ChallengeModule } from './challenge/challenge.module'
import { DailyModule } from './daily/daily.module'
import { LeaderboardModule } from './leaderboard/leaderboard.module'
import { EconomyModule } from './economy/economy.module'
import { RankModule } from './rank/rank.module'
import { AiModule } from './ai/ai.module'
import { ItemModule } from './item/item.module'
import { AchievementModule } from './achievement/achievement.module'
import { WordApplyModule } from './word-apply/word-apply.module'
import { AdminModule } from './admin/admin.module'
import { SupportModule } from './support/support.module'
import { MailModule } from './mail/mail.module'
import { AnnouncementModule } from './announcement/announcement.module'
import { OutboxModule } from './outbox/outbox.module'
import { HealthModule } from './health/health.module'
import { HistoryModule } from './history/history.module'
import { RateLimitGuard } from './common/rate-limit.guard'
import { entities as entityList } from './database/entities'

@Module({
  imports: [
    TypeOrmModule.forRoot({
      type: 'postgres',
      host: config.db.host,
      port: config.db.port,
      username: config.db.username,
      password: config.db.password,
      database: config.db.database,
      entities: entityList,
      synchronize: config.db.synchronize,
      migrations: [join(__dirname, 'migrations', '*.{ts,js}')],
      migrationsRun: config.db.migrationsRun,
    }),
    ScheduleModule.forRoot(),
    RedisModule,
    DictionaryModule,
    GridPoolModule,
    GameModule,
    AuthModule,
    LevelModule,
    PokedexModule,
    MatchModule,
    ChallengeModule,
    DailyModule,
    LeaderboardModule,
    EconomyModule,
    RankModule,
    AiModule,
    ItemModule,
    AchievementModule,
    WordApplyModule,
    OutboxModule,
    HealthModule,
    HistoryModule,
    AdminModule,
    SupportModule,
    MailModule,
    AnnouncementModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: RateLimitGuard,
    },
  ],
})
export class AppModule {}
