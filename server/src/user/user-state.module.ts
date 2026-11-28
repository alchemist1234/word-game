import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { UserEntity } from './user.entity'
import { UserRestrictionEntity } from './user-restriction.entity'
import { UserStateService } from './user-state.service'

@Module({
  imports: [TypeOrmModule.forFeature([UserEntity, UserRestrictionEntity])],
  providers: [UserStateService],
  exports: [UserStateService],
})
export class UserStateModule {}
