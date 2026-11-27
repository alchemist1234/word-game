import { Module } from '@nestjs/common'
import { JwtModule } from '@nestjs/jwt'
import { TypeOrmModule } from '@nestjs/typeorm'
import { AdminUserEntity } from '../user/admin-user.entity'
import { AdminRoleEntity } from '../role/admin-role.entity'
import { AdminPermissionEntity } from '../role/admin-permission.entity'
import { AdminRolePermissionEntity } from '../role/admin-role-permission.entity'
import { AdminUserRoleEntity } from '../role/admin-user-role.entity'
import { AdminMfaEntity } from '../mfa/admin-mfa.entity'
import { AdminRoleService } from '../role/admin-role.service'
import { AdminMfaService } from '../mfa/admin-mfa.service'
import { AdminPasswordService } from '../auth/admin-password.service'
import { AdminJwtGuard } from './admin-jwt.guard'
import { AdminPermissionsGuard } from './admin-permissions.guard'
import { config } from '../../common/config'

/**
 * 管理端鉴权底座：独立 JWT secret + Guard + RBAC/MFA 服务。
 * 各 admin 子模块 import 本模块即可拿到 JwtService / 仓库 / Guard。
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      AdminUserEntity,
      AdminRoleEntity,
      AdminPermissionEntity,
      AdminRolePermissionEntity,
      AdminUserRoleEntity,
      AdminMfaEntity,
    ]),
    JwtModule.register({
      secret: config.admin.jwtSecret,
      signOptions: { expiresIn: config.admin.tokenTtlSeconds },
    }),
  ],
  providers: [
    AdminJwtGuard,
    AdminPermissionsGuard,
    AdminPasswordService,
    AdminRoleService,
    AdminMfaService,
  ],
  exports: [
    AdminJwtGuard,
    AdminPermissionsGuard,
    AdminPasswordService,
    AdminRoleService,
    AdminMfaService,
    TypeOrmModule,
    JwtModule,
  ],
})
export class AdminSecurityModule {}
