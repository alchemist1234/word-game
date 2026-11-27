import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { DictionaryEntity } from '../../dictionary/dictionary.entity'
import { AdminDictionaryService } from './admin-dictionary.service'
import { AdminDictionaryController } from './admin-dictionary.controller'
import { AdminSecurityModule } from '../common/admin-security.module'
import { AdminAuditModule } from '../audit/admin-audit.module'
import { DictionaryModule } from '../../dictionary/dictionary.module'

@Module({
  imports: [
    TypeOrmModule.forFeature([DictionaryEntity]),
    AdminSecurityModule,
    AdminAuditModule,
    DictionaryModule,
  ],
  controllers: [AdminDictionaryController],
  providers: [AdminDictionaryService],
})
export class AdminDictionaryModule {}
