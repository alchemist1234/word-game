import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { UserRestrictionEntity } from '../../user/user-restriction.entity'
import { AdminUserNoteEntity } from './admin-user-note.entity'
import { UserStateModule } from '../../user/user-state.module'
import { AdminPlayerService } from './admin-player.service'
import { AdminPlayerController } from './admin-player.controller'
import { AdminSecurityModule } from '../common/admin-security.module'
import { AdminAuditModule } from '../audit/admin-audit.module'

@Module({
  imports: [
    TypeOrmModule.forFeature([UserRestrictionEntity, AdminUserNoteEntity]),
    UserStateModule,
    AdminSecurityModule,
    AdminAuditModule,
  ],
  controllers: [AdminPlayerController],
  providers: [AdminPlayerService],
})
export class AdminPlayerModule {}
