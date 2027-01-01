import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import { AccessTokenGuard, AuthenticatedRequest as Req_ } from '../auth/access-token.guard';
import { CreateMissionDto, DecisionDto, ParticipateDto } from './missions.dto';
import { MissionsService } from './missions.service';

@Controller()
@UseGuards(AccessTokenGuard)
export class MissionsController {
  constructor(private readonly missions: MissionsService) {}

  @Get('missions') available(@Req() r: Req_) { return this.missions.available(r.authUser!.userId); }
  @Get('missions/mine') mine(@Req() r: Req_) { return this.missions.mine(r.authUser!.userId); }
  @Get('missions/:id/results') results(@Req() r: Req_, @Param('id', ParseUUIDPipe) id: string) { return this.missions.results(r.authUser!.userId, id); }
  @Get('admin/missions') toReview(@Req() r: Req_) { return this.missions.pendingReview(r.authUser!.userId); }
  @Post('missions') create(@Req() r: Req_, @Body() dto: CreateMissionDto) { return this.missions.create(r.authUser!.userId, dto); }
  @Post('missions/:id/submit') submit(@Req() r: Req_, @Param('id', ParseUUIDPipe) id: string) { return this.missions.submit(r.authUser!.userId, id); }
  @Post('missions/:id/close') close(@Req() r: Req_, @Param('id', ParseUUIDPipe) id: string) { return this.missions.close(r.authUser!.userId, id); }
  @Post('missions/:id/participate') participate(@Req() r: Req_, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ParticipateDto) {
    return this.missions.participate(r.authUser!.userId, id, dto);
  }
  @Post('admin/missions/:id/review') review(@Req() r: Req_, @Param('id', ParseUUIDPipe) id: string, @Body() dto: DecisionDto) {
    return this.missions.review(r.authUser!.userId, id, dto.approve);
  }
  @Get('admin/participations') pending(@Req() r: Req_) { return this.missions.pending(r.authUser!.userId); }
  @Post('admin/participations/:id/decide') decide(@Req() r: Req_, @Param('id', ParseUUIDPipe) id: string, @Body() dto: DecisionDto) {
    return this.missions.decide(r.authUser!.userId, id, dto.approve);
  }
}
