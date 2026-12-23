import {
  BadRequestException,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
} from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { Request } from 'express';
import { LiveKitWebhookService } from './livekit-webhook.service';

@SkipThrottle()
@Controller('webhooks')
export class LiveKitWebhookController {
  constructor(private readonly webhooks: LiveKitWebhookService) {}

  @Post('livekit')
  @HttpCode(HttpStatus.OK)
  receive(@Req() request: Request) {
    if (!Buffer.isBuffer(request.body)) {
      throw new BadRequestException('Expected application/webhook+json raw payload');
    }

    return this.webhooks.receive(
      request.body.toString('utf8'),
      request.header('authorization') ?? undefined,
    );
  }
}
