import { Module } from '@nestjs/common';
import { FinancialNotifier } from './financial-notifier';
import { LedgerService } from './ledger.service';

@Module({ providers: [LedgerService, FinancialNotifier], exports: [LedgerService] })
export class LedgerModule {}
