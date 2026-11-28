import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { JwtModule } from '@nestjs/jwt'
import { UserEntity } from '../user/user.entity'
import { UserAuthEntity } from '../user/user-auth.entity'
import { config } from '../common/config'
import { AuthService } from './auth.service'
import { AuthController } from './auth.controller'
import { JwtAuthGuard } from './jwt.guard'
import { UserStateModule } from '../user/user-state.module'

const JWT_SECRET = config.jwtSecret

@Module({
  imports: [
    TypeOrmModule.forFeature([UserEntity, UserAuthEntity]),
    UserStateModule,
    JwtModule.register({
      secret: JWT_SECRET,
      signOptions: { expiresIn: '7d' },
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, JwtAuthGuard],
  exports: [JwtAuthGuard, AuthService, JwtModule, UserStateModule],
})
export class AuthModule {}
