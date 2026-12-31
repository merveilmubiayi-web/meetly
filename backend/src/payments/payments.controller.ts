import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import { AccessTokenGuard, AuthenticatedRequest as R } from '../auth/access-token.guard';
import { ApproveDto, GiftDto, KeyDto, PaymentDto, ReleaseDto, SubscribeDto, TopUpDto } from './payments.dto';
import { PaymentsService } from './payments.service';

/** Sans jeton : l'authenticité est vérifiée par la signature du prestataire. */
@Controller('payments')
export class PaymentWebhookController {
  constructor(private readonly payments: PaymentsService) {}

  @Post('webhook')
  webhook(@Body() body: Record<string, unknown>, @Headers() headers: Record<string, unknown>) {
    return this.payments.webhook(body, headers);
  }
}

@Controller()
@UseGuards(AccessTokenGuard)
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Get('wallet') wallet(@Req() r: R) { return this.payments.wallet(r.authUser!.userId); }
  @Post('payments/topup') topUp(@Req() r: R, @Body() d: TopUpDto) { return this.payments.topUp(r.authUser!.userId, d); }
  @Post('payments/payout') payout(@Req() r: R, @Body() d: PaymentDto) { return this.payments.payout(r.authUser!.userId, d); }
  @Post('gifts/send') gift(@Req() r: R, @Body() d: GiftDto) { return this.payments.gift(r.authUser!.userId, d.clientKey, d.creatorId, d.gift); }
  @Post('subscriptions/premium') premium(@Req() r: R, @Body() d: KeyDto) { return this.payments.premium(r.authUser!.userId, d.clientKey); }
  @Post('subscriptions/creator') subscribe(@Req() r: R, @Body() d: SubscribeDto) { return this.payments.subscribe(r.authUser!.userId, d.clientKey, d.creatorId); }
  @Post('badge/request') badge(@Req() r: R) { return this.payments.badge(r.authUser!.userId); }
  @Get('admin/badges') badges(@Req() r: R) { return this.payments.badgeRequests(r.authUser!.userId); }
  @Post('admin/badges/:id') decide(@Req() r: R, @Param('id', ParseUUIDPipe) id: string, @Body() d: ApproveDto) {
    return this.payments.decideBadge(r.authUser!.userId, id, d.approve);
  }
  @Post('admin/earnings/release') release(@Req() r: R, @Body() d: ReleaseDto) {
    return this.payments.release(r.authUser!.userId, d.clientKey, d.userId, d.amountCents);
  }
}
