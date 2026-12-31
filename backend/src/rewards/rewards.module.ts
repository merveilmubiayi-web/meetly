import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { LedgerModule } from '../ledger/ledger.module';
import { FraudModule } from '../fraud/fraud.module';
import { MediaModule } from '../media/media.module';
import { RewardsController } from './rewards.controller';
import { RewardsService } from './rewards.service';

@Module({ imports: [AuthModule, LedgerModule, MediaModule, FraudModule], controllers: [RewardsController], providers: [RewardsService] })
export class RewardsModule {}
