import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { LedgerModule } from '../ledger/ledger.module';
import { PaymentProvider } from './payment-provider';
import { PaymentWebhookController, PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';

@Module({
  imports: [AuthModule, LedgerModule],
  controllers: [PaymentWebhookController, PaymentsController],
  providers: [PaymentsService, PaymentProvider],
})
export class PaymentsModule {}
