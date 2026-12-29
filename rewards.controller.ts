import { Controller, Get, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import { AccessTokenGuard, AuthenticatedRequest } from '../auth/access-token.guard';
import { RewardsService } from './rewards.service';

@Controller('rewards')
@UseGuards(AccessTokenGuard)
export class RewardsController {
  constructor(private readonly rewards: RewardsService) {}

  @Get('me') me(@Req() req: AuthenticatedRequest) { return this.rewards.overview(req.authUser!.userId); }

  @Get('available') available(@Req() req: AuthenticatedRequest) { return this.rewards.offers(req.authUser!.userId); }

  @Post('campaigns/:id/sessions')
  start(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.rewards.start(req.authUser!.userId, id);
  }

  @Post('sessions/:id/complete')
  complete(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.rewards.complete(req.authUser!.userId, id);
  }
}
