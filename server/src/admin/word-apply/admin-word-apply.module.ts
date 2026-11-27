import { Module } from '@nestjs/common'
import { AdminWordApplyService } from './admin-word-apply.service'
import { AdminWordApplyController } from './admin-word-apply.controller'
import { AdminSecurityModule } from '../common/admin-security.module'
import { AdminAuditModule } from '../audit/admin-audit.module'
import { DictionaryModule } from '../../dictionary/dictionary.module'

@Module({
  imports: [
    AdminSecurityModule,
    AdminAuditModule,
    DictionaryModule,
  ],
  controllers: [AdminWordApplyController],
  providers: [AdminWordApplyService],
})
export class AdminWordApplyModule {}
