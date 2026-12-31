import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { AccessTokenGuard, AuthenticatedRequest as R } from '../auth/access-token.guard';
import { InsightsService } from './insights.service';

@Controller()
@UseGuards(AccessTokenGuard)
export class InsightsController {
  constructor(private readonly insights: InsightsService) {}
  @Get('advertisers/dashboard') dashboard(@Req() r: R) { return this.insights.advertiser(r.authUser!.userId); }
  @Get('admin/stats') stats(@Req() r: R) { return this.insights.platform(r.authUser!.userId); }
}
