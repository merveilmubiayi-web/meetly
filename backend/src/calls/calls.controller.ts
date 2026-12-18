import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { AccessTokenGuard, AuthenticatedRequest } from '../auth/access-token.guard';
import { IsIn, IsUUID } from 'class-validator';
import { CallsService } from './calls.service';

class CreateCallDto {
  @IsUUID() targetUserId!: string;
  @IsIn(['AUDIO', 'VIDEO']) type!: 'AUDIO' | 'VIDEO';
}
class RespondCallDto {
  @IsIn(['ACCEPTED', 'REJECTED']) response!: 'ACCEPTED' | 'REJECTED';
}

@Controller('calls')
@UseGuards(AccessTokenGuard)
export class CallsController {
  constructor(private readonly calls: CallsService) {}

  @Get('incoming')
  incoming(@Req() req: AuthenticatedRequest) {
    return this.calls.listIncoming(req.authUser!.userId);
  }

  @Get(':callId')
  getOne(@Req() req: AuthenticatedRequest, @Param('callId') id: string) {
    return this.calls.getForParticipant(req.authUser!.userId, id);
  }

  @Post()
  create(@Req() req: AuthenticatedRequest, @Body() body: CreateCallDto) {
    return this.calls.create(req.authUser!.userId, body.targetUserId, body.type);
  }

  @Post(':callId/respond')
  respond(@Req() req: AuthenticatedRequest, @Param('callId') id: string, @Body() body: RespondCallDto) {
    return this.calls.respond(req.authUser!.userId, id, body.response);
  }

  @Post(':callId/cancel')
  cancel(@Req() req: AuthenticatedRequest, @Param('callId') id: string) {
    return this.calls.finish(req.authUser!.userId, id, 'CANCELLED');
  }

  @Post(':callId/end')
  end(@Req() req: AuthenticatedRequest, @Param('callId') id: string) {
    return this.calls.finish(req.authUser!.userId, id, 'ENDED');
  }

  @Post(':callId/token')
  token(@Req() req: AuthenticatedRequest, @Param('callId') id: string) {
    return this.calls.token(req.authUser!.userId, id);
  }
}
