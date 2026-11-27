import { Module } from '@nestjs/common'
import { AdminUserEntity } from './admin-user.entity'
import { AdminUserService } from './admin-user.service'
import { AdminUserController } from './admin-user.controller'
import { TypeOrmModule } from '@nestjs/typeorm'
import { AdminAuditModule } from '../audit/admin-audit.module'
import { AdminSecurityModule } from '../common/admin-security.module'

@Module({
  imports: [
    TypeOrmModule.forFeature([AdminUserEntity]),
    AdminSecurityModule,
    AdminAuditModule,
  ],
  controllers: [AdminUserController],
  providers: [AdminUserService],
  exports: [AdminUserService],
})
export class AdminUserModule {}
