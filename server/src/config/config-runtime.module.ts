import { Module } from '@nestjs/common'
import { TypeOrmModule } from '@nestjs/typeorm'
import { ConfigVersionEntity } from './config-version.entity'
import { ConfigRuntimeService } from './config-runtime.service'

@Module({
  imports: [TypeOrmModule.forFeature([ConfigVersionEntity])],
  providers: [ConfigRuntimeService],
  exports: [ConfigRuntimeService, TypeOrmModule],
})
export class ConfigRuntimeModule {}
