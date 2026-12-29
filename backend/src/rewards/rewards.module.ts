import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { LedgerModule } from '../ledger/ledger.module';
import { RewardsController } from './rewards.controller';
import { RewardsService } from './rewards.service';

@Module({ imports: [AuthModule, LedgerModule], controllers: [RewardsController], providers: [RewardsService] })
export class RewardsModule {}
