import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { LedgerModule } from '../ledger/ledger.module';
import { MediaModule } from '../media/media.module';
import { AdDeliveryService } from './ad-delivery.service';
import { AdsController } from './ads.controller';
import { AdsService } from './ads.service';

@Module({
  imports: [AuthModule, LedgerModule, MediaModule],
  controllers: [AdsController],
  providers: [AdsService, AdDeliveryService],
})
export class AdsModule {}
