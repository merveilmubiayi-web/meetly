import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  NotFoundException,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthService } from './auth.service';
import { AccessTokenGuard, AuthenticatedRequest } from './access-token.guard';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { RefreshDto } from './dto/refresh.dto';
import { SyncSupabaseDto } from './dto/sync-supabase.dto';
import { Throttle } from '@nestjs/throttler';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('register')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(HttpStatus.CREATED)
  register(@Body() body: RegisterDto, @Headers('user-agent') deviceLabel?: string) {
    this.assertPasswordAuthEnabled();
    return this.auth.register({ ...body, deviceLabel });
  }

  @Post('sync-supabase')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  syncSupabase(
    @Body() body: SyncSupabaseDto,
    @Headers('user-agent') deviceLabel?: string,
  ) {
    return this.auth.syncSupabaseIdentity({
      ...body,
      deviceLabel: body.deviceLabel || deviceLabel,
    });
  }

  @Post('login')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  login(@Body() body: LoginDto, @Headers('user-agent') deviceLabel?: string) {
    this.assertPasswordAuthEnabled();
    return this.auth.login({ ...body, deviceLabel });
  }

  @Post('refresh')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  refresh(@Body() body: RefreshDto) {
    return this.auth.refresh(body.refreshToken);
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @UseGuards(AccessTokenGuard)
  logout(@Req() request: AuthenticatedRequest) {
    return this.auth.logout(request.authUser!.userId, request.authUser!.sessionId);
  }

  @Get('sessions')
  @UseGuards(AccessTokenGuard)
  sessions(@Req() request: AuthenticatedRequest) {
    return this.auth.listSessions(
      request.authUser!.userId,
      request.authUser!.sessionId,
    );
  }

  @Delete('sessions/:sessionId')
  @HttpCode(HttpStatus.OK)
  @UseGuards(AccessTokenGuard)
  revokeSession(
    @Req() request: AuthenticatedRequest,
    @Param('sessionId') sessionId: string,
  ) {
    return this.auth.revokeSession(request.authUser!.userId, sessionId);
  }

  @Get('me')
  @UseGuards(AccessTokenGuard)
  me(@Req() request: AuthenticatedRequest) {
    return this.auth.me(request.authUser!.userId);
  }

  // L'app se connecte via Supabase. Une inscription directe ici, sans e-mail vérifié,
  // permettrait de réserver l'adresse d'autrui et de bloquer son compte.
  private assertPasswordAuthEnabled(): void {
    if (process.env.ALLOW_PASSWORD_AUTH !== 'true') throw new NotFoundException();
  }
}
