import { Module } from '@nestjs/common'
import { AiService } from './ai.service'
import { ConfigRuntimeModule } from '../config/config-runtime.module'

@Module({
  imports: [ConfigRuntimeModule],
  providers: [AiService],
  exports: [AiService],
})
export class AiModule {}
