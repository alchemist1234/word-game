import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { ConfigVersionEntity } from '../../config/config-version.entity'
import { ConfigRuntimeModule } from '../../config/config-runtime.module'
import { AdminConfigService } from './admin-config.service'
import { AdminConfigController } from './admin-config.controller'
import { AdminSecurityModule } from '../common/admin-security.module'
import { AdminAuditModule } from '../audit/admin-audit.module'

@Module({
  imports: [
    TypeOrmModule.forFeature([ConfigVersionEntity]),
    ConfigRuntimeModule,
    AdminSecurityModule,
    AdminAuditModule,
  ],
  controllers: [AdminConfigController],
  providers: [AdminConfigService],
})
export class AdminConfigModule {}
