import { ChallengeAttemptEntity } from '../challenge/challenge-attempt.entity'
import { ChallengeEntity } from '../challenge/challenge.entity'
import { DailyAttemptEntity } from '../daily/daily-attempt.entity'
import { DailyChallengeEntity } from '../daily/daily-challenge.entity'
import { DailyRewardClaimEntity } from '../daily/daily-reward-claim.entity'
import { DictionaryEntity } from '../dictionary/dictionary.entity'
import { GameSettlementEntity } from '../game/game-settlement.entity'
import { GameHistoryEntity } from '../history/game-history.entity'
import { GridPoolEntity } from '../grid-pool/grid-pool.entity'
import { LeaderboardSnapshotEntity } from '../leaderboard/leaderboard-snapshot.entity'
import { MatchPlayerEntity } from '../match/match-player.entity'
import { MatchEntity } from '../match/match.entity'
import { OutboxEventEntity } from '../outbox/outbox-event.entity'
import { UserAchievementEntity } from '../achievement/user-achievement.entity'
import { UserAuthEntity } from '../user/user-auth.entity'
import { UserFoundWordEntity } from '../user/user-found-word.entity'
import { UserItemEntity } from '../item/user-item.entity'
import { UserProgressEntity } from '../user/user-progress.entity'
import { UserEntity } from '../user/user.entity'
import { WordApplyEntity } from '../word-apply/word-apply.entity'
import { SeasonSettlementEntity } from '../rank/season-settlement.entity'
import { AdminUserEntity } from '../admin/user/admin-user.entity'
import { AdminAuditEntity } from '../admin/audit/admin-audit.entity'
import { SensitiveWordEntity } from '../sensitive-word/sensitive-word.entity'
import { AdminRoleEntity } from '../admin/role/admin-role.entity'
import { AdminPermissionEntity } from '../admin/role/admin-permission.entity'
import { AdminRolePermissionEntity } from '../admin/role/admin-role-permission.entity'
import { AdminUserRoleEntity } from '../admin/role/admin-user-role.entity'
import { AdminMfaEntity } from '../admin/mfa/admin-mfa.entity'
import { ConfigVersionEntity } from '../config/config-version.entity'
import { ReportEntity } from '../support/report.entity'
import { SupportTicketEntity } from '../support/support-ticket.entity'
import { TicketMessageEntity } from '../support/ticket-message.entity'
import { UserRestrictionEntity } from '../user/user-restriction.entity'
import { AdminUserNoteEntity } from '../admin/user/admin-user-note.entity'
import { EconomyLedgerEntity } from '../economy/economy-ledger.entity'
import { MailMessageEntity } from '../mail/mail-message.entity'
import { MailDeliveryEntity } from '../mail/mail-delivery.entity'
import { AnnouncementEntity } from '../announcement/announcement.entity'

export const entities = [
  DictionaryEntity,
  GridPoolEntity,
  UserEntity,
  UserAuthEntity,
  UserProgressEntity,
  UserFoundWordEntity,
  MatchEntity,
  MatchPlayerEntity,
  ChallengeEntity,
  ChallengeAttemptEntity,
  DailyChallengeEntity,
  DailyAttemptEntity,
  DailyRewardClaimEntity,
  LeaderboardSnapshotEntity,
  UserItemEntity,
  UserAchievementEntity,
  WordApplyEntity,
  GameSettlementEntity,
  GameHistoryEntity,
  OutboxEventEntity,
  SeasonSettlementEntity,
  AdminUserEntity,
  AdminAuditEntity,
  SensitiveWordEntity,
  AdminRoleEntity,
  AdminPermissionEntity,
  AdminRolePermissionEntity,
  AdminUserRoleEntity,
  AdminMfaEntity,
  ConfigVersionEntity,
  ReportEntity,
  SupportTicketEntity,
  TicketMessageEntity,
  UserRestrictionEntity,
  AdminUserNoteEntity,
  EconomyLedgerEntity,
  MailMessageEntity,
  MailDeliveryEntity,
  AnnouncementEntity,
]
