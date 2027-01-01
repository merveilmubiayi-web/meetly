import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { AccessTokenGuard, AuthenticatedRequest } from '../auth/access-token.guard';
import { AdDeliveryService } from './ad-delivery.service';
import { AdEventDto, CreateAdvertiserDto, CreateCampaignDto, ReviewCampaignDto } from './ads.dto';
import { AdsService } from './ads.service';

@Controller()
@UseGuards(AccessTokenGuard)
export class AdsController {
  constructor(private readonly ads: AdsService, private readonly delivery: AdDeliveryService) {}

  @Get('ads/feed')
  feed(@Req() req: AuthenticatedRequest, @Query('postId') postId?: string) {
    return this.delivery.next(req.authUser!.userId, postId);
  }

  @Get('creator/earnings')
  earnings(@Req() req: AuthenticatedRequest) { return this.delivery.earnings(req.authUser!.userId); }

  @Post('ads/events/impression')
  impression(@Req() req: AuthenticatedRequest, @Body() dto: AdEventDto) {
    return this.delivery.impression(req.authUser!.userId, dto.impressionId);
  }

  @Post('ads/events/click')
  click(@Req() req: AuthenticatedRequest, @Body() dto: AdEventDto) {
    return this.delivery.click(req.authUser!.userId, dto.impressionId);
  }

  @Post('campaigns/:id/end')
  end(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.ads.end(req.authUser!.userId, id);
  }

  @Post('advertisers')
  createAdvertiser(@Req() req: AuthenticatedRequest, @Body() dto: CreateAdvertiserDto) {
    return this.ads.createAdvertiser(req.authUser!.userId, dto);
  }

  @Get('advertisers/me')
  me(@Req() req: AuthenticatedRequest) { return this.ads.me(req.authUser!.userId); }

  @Post('campaigns')
  create(@Req() req: AuthenticatedRequest, @Body() dto: CreateCampaignDto) {
    return this.ads.createCampaign(req.authUser!.userId, dto);
  }

  @Get('campaigns')
  list(@Req() req: AuthenticatedRequest) { return this.ads.listCampaigns(req.authUser!.userId); }

  @Post('campaigns/:id/submit')
  submit(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.ads.submit(req.authUser!.userId, id);
  }

  @Post('campaigns/:id/pause')
  pause(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.ads.pause(req.authUser!.userId, id);
  }

  @Post('campaigns/:id/resume')
  resume(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.ads.resume(req.authUser!.userId, id);
  }

  @Get('admin/campaigns')
  pendingReview(@Req() req: AuthenticatedRequest) { return this.ads.pendingReview(req.authUser!.userId); }

  @Post('admin/campaigns/:id/review')
  review(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReviewCampaignDto) {
    return this.ads.review(req.authUser!.userId, id, dto.decision);
  }
}
