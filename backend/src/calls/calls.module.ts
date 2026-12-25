import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { TranslationsModule } from '../translations/translations.module';
import { CallsController } from './calls.controller';
import { CallsGateway } from './calls.gateway';
import { CallsService } from './calls.service';
import { LiveKitWebhookController } from './livekit-webhook.controller';
import { LiveKitWebhookService } from './livekit-webhook.service';

@Module({
  imports: [AuthModule, TranslationsModule],
  controllers: [CallsController, LiveKitWebhookController],
  providers: [CallsService, CallsGateway, LiveKitWebhookService],
})
export class CallsModule {}
