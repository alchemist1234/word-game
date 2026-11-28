import { Module } from '@nestjs/common'
import { AdminAuthModule } from './auth/admin-auth.module'
import { AdminUserModule } from './user/admin-user.module'
import { AdminWordApplyModule } from './word-apply/admin-word-apply.module'
import { AdminDictionaryModule } from './dictionary/admin-dictionary.module'
import { AdminSensitiveWordModule } from './sensitive-word/admin-sensitive-word.module'
import { AdminDashboardModule } from './dashboard/admin-dashboard.module'
import { AdminAuditModule } from './audit/admin-audit.module'
import { AdminConfigModule } from './config/admin-config.module'
import { AdminSupportModule } from './support/admin-support.module'
import { AdminPlayerModule } from './user/admin-player.module'
import { AdminEconomyModule } from './economy/admin-economy.module'
import { AdminMailModule } from './mail/admin-mail.module'
import { AdminAnnouncementModule } from './announcement/admin-announcement.module'

/** 运营管理端 P0 总模块（前缀 /api/admin） */
@Module({
  imports: [
    AdminAuthModule,
    AdminUserModule,
    AdminWordApplyModule,
    AdminDictionaryModule,
    AdminSensitiveWordModule,
    AdminDashboardModule,
    AdminAuditModule,
    AdminConfigModule,
    AdminSupportModule,
    AdminPlayerModule,
    AdminEconomyModule,
    AdminMailModule,
    AdminAnnouncementModule,
  ],
})
export class AdminModule {}
