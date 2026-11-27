import { Module } from '@nestjs/common'
import { JwtModule } from '@nestjs/jwt'
import { TypeOrmModule } from '@nestjs/typeorm'
import { AdminUserEntity } from '../user/admin-user.entity'
import { AdminJwtGuard } from './admin-jwt.guard'
import { AdminPermissionsGuard } from './admin-permissions.guard'
import { config } from '../../common/config'

/**
 * 管理端鉴权底座：独立 JWT secret + Guard。
 * 各 admin 子模块 import 本模块即可拿到 JwtService / AdminUserEntity 仓库 / Guard。
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([AdminUserEntity]),
    JwtModule.register({
      secret: config.admin.jwtSecret,
      signOptions: { expiresIn: config.admin.tokenTtlSeconds },
    }),
  ],
  providers: [AdminJwtGuard, AdminPermissionsGuard],
  exports: [AdminJwtGuard, AdminPermissionsGuard, TypeOrmModule, JwtModule],
})
export class AdminSecurityModule {}
