import { LiveGuestDto } from './dto/live-guest.dto';
import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { AccessTokenGuard, AuthenticatedRequest } from '../auth/access-token.guard';
import { IsBoolean, IsIn, IsNotEmpty, IsString, IsUUID, MaxLength } from 'class-validator';
import { CallsService } from './calls.service';

class CreateCallDto {
  @IsUUID() targetUserId!: string;
  @IsIn(['AUDIO', 'VIDEO']) type!: 'AUDIO' | 'VIDEO';
}
class InviteCallDto {
  @IsUUID() targetUserId!: string;
}
class RespondCallDto {
  @IsIn(['ACCEPTED', 'REJECTED']) response!: 'ACCEPTED' | 'REJECTED';
}
class LiveTokenDto {
  @IsString() @IsNotEmpty() @MaxLength(256) roomName!: string;
  @IsBoolean() isHost!: boolean;
}
class PushTokenDto {
  @IsString() @IsNotEmpty() @MaxLength(512) token!: string;
  @IsIn(['ios', 'android']) platform!: string;
}
class RemovePushTokenDto {
  @IsString() @IsNotEmpty() @MaxLength(512) token!: string;
}

@Controller('calls')
@UseGuards(AccessTokenGuard)
export class CallsController {
  constructor(private readonly calls: CallsService) {}

  @Get('incoming')
  incoming(@Req() req: AuthenticatedRequest) {
    return this.calls.listIncoming(req.authUser!.userId);
  }

  @Get('history')
  history(@Req() req: AuthenticatedRequest) {
    return this.calls.listHistory(req.authUser!.userId);
  }

  @Get(':callId')
  getOne(@Req() req: AuthenticatedRequest, @Param('callId') id: string) {
    return this.calls.getForParticipant(req.authUser!.userId, id);
  }

  @Post('push-token')
  registerPushToken(@Req() req: AuthenticatedRequest, @Body() body: PushTokenDto) {
    return this.calls.registerPushToken(req.authUser!.userId, body.token, body.platform);
  }

  @Post('push-token/remove')
  unregisterPushToken(@Req() req: AuthenticatedRequest, @Body() body: RemovePushTokenDto) {
    return this.calls.unregisterPushToken(req.authUser!.userId, body.token);
  }

  @Post('live-guest')
  liveGuest(@Req() req: AuthenticatedRequest, @Body() body: LiveGuestDto) {
    const rawSupabaseToken = req.headers['x-supabase-access-token'];
    const supabaseAccessToken = typeof rawSupabaseToken === 'string' ? rawSupabaseToken : undefined;
    return this.calls.setLiveGuest(req.authUser!.userId, body.roomName, body.userId, body.allow, supabaseAccessToken);
  }

  @Post('live-token')
  liveToken(@Req() req: AuthenticatedRequest, @Body() body: LiveTokenDto) {
    const rawSupabaseToken = req.headers['x-supabase-access-token'];
    const supabaseAccessToken = typeof rawSupabaseToken === 'string' ? rawSupabaseToken : undefined;
    return this.calls.liveStreamToken(req.authUser!.userId, body.roomName, body.isHost, supabaseAccessToken);
  }

  @Post()
  create(@Req() req: AuthenticatedRequest, @Body() body: CreateCallDto) {
    const rawSupabaseToken = req.headers['x-supabase-access-token'];
    const supabaseAccessToken = typeof rawSupabaseToken === 'string' ? rawSupabaseToken : undefined;
    return this.calls.create(req.authUser!.userId, body.targetUserId, body.type, supabaseAccessToken);
  }

  @Post(':callId/invite')
  invite(@Req() req: AuthenticatedRequest, @Param('callId') id: string, @Body() body: InviteCallDto) {
    return this.calls.invite(req.authUser!.userId, id, body.targetUserId);
  }

  @Post(':callId/respond')
  respond(@Req() req: AuthenticatedRequest, @Param('callId') id: string, @Body() body: RespondCallDto) {
    const rawSupabaseToken = req.headers['x-supabase-access-token'];
    const supabaseAccessToken = typeof rawSupabaseToken === 'string' ? rawSupabaseToken : undefined;
    return this.calls.respond(req.authUser!.userId, id, body.response, supabaseAccessToken);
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
    const rawSupabaseToken = req.headers['x-supabase-access-token'];
    const supabaseAccessToken = typeof rawSupabaseToken === 'string' ? rawSupabaseToken : undefined;
    return this.calls.token(req.authUser!.userId, id, supabaseAccessToken);
  }
}
