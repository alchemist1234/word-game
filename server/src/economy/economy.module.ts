import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { UserEntity } from '../user/user.entity'
import { EconomyLedgerEntity } from './economy-ledger.entity'
import { EconomyService } from './economy.service'
import { EconomyLedgerService } from './economy-ledger.service'
import { EconomyController } from './economy.controller'
import { AuthModule } from '../auth/auth.module'

@Module({
  imports: [TypeOrmModule.forFeature([UserEntity, EconomyLedgerEntity]), AuthModule],
  controllers: [EconomyController],
  providers: [EconomyService, EconomyLedgerService],
  exports: [EconomyService, EconomyLedgerService, TypeOrmModule],
})
export class EconomyModule {}
