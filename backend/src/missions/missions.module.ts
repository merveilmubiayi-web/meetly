import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { LedgerModule } from '../ledger/ledger.module';
import { FraudModule } from '../fraud/fraud.module';
import { MissionsController } from './missions.controller';
import { MissionsService } from './missions.service';

@Module({ imports: [AuthModule, LedgerModule, FraudModule], controllers: [MissionsController], providers: [MissionsService] })
export class MissionsModule {}
