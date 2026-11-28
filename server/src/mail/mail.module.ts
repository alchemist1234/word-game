import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { MailMessageEntity } from './mail-message.entity'
import { MailDeliveryEntity } from './mail-delivery.entity'
import { MailService } from './mail.service'
import { MailController } from './mail.controller'
import { AuthModule } from '../auth/auth.module'
import { EconomyModule } from '../economy/economy.module'

@Module({
  imports: [
    TypeOrmModule.forFeature([MailMessageEntity, MailDeliveryEntity]),
    AuthModule,
    EconomyModule,
  ],
  controllers: [MailController],
  providers: [MailService],
  exports: [MailService, TypeOrmModule],
})
export class MailModule {}
