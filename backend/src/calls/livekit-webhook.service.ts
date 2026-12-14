import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { WebhookReceiver } from 'livekit-server-sdk';
import { DatabaseService } from '../database/database.service';

type LiveKitEvent = {
  id?: string;
  event?: string;
  room?: { name?: string };
  participant?: { identity?: string };
};

@Injectable()
export class LiveKitWebhookService {
  constructor(
    private readonly config: ConfigService,
    private readonly db: DatabaseService,
  ) {}

  async receive(body: string, authorization?: string) {
    const apiKey = this.config.get<string>('LIVEKIT_API_KEY');
    const apiSecret = this.config.get<string>('LIVEKIT_API_SECRET');
    if (!apiKey || !apiSecret) {
      throw new ServiceUnavailableException('LiveKit webhook verification is not configured');
    }

    let event: LiveKitEvent;
    try {
      const receiver = new WebhookReceiver(apiKey, apiSecret);
      event = (await receiver.receive(body, authorization)) as LiveKitEvent;
    } catch {
      throw new UnauthorizedException('Invalid LiveKit webhook signature');
    }

    if (
      !event.id ||
      event.id.length > 128 ||
      !event.event ||
      event.event.length > 64
    ) {
      throw new BadRequestException('Invalid LiveKit webhook event');
    }

    return this.processEvent(event);
  }

  async processEvent(event: LiveKitEvent) {
    const roomName = event.room?.name ?? null;
    const now = new Date();

    try {
      await this.db.$transaction(async (tx) => {
        await tx.liveKitWebhookEvent.create({
          data: {
            eventId: event.id!,
            event: event.event!,
            roomName,
            receivedAt: now,
            processedAt: now,
          },
        });

        if (!roomName) return;

        const call = await tx.call.findUnique({
          where: { roomName },
          select: { id: true, status: true },
        });
        if (!call) return;

        if (event.event === 'room_finished') {
          await tx.call.updateMany({
            where: { id: call.id, status: { in: ['RINGING', 'ACCEPTED'] } },
            data: { status: 'ENDED', endedAt: now },
          });
          await tx.callParticipant.updateMany({
            where: { callId: call.id, leftAt: null },
            data: { leftAt: now },
          });
          return;
        }

        const identity = event.participant?.identity;
        if (!identity) return;

        if (event.event === 'participant_joined') {
          if (call.status !== 'ACCEPTED') return;
          await tx.callParticipant.updateMany({
            where: {
              callId: call.id,
              userId: identity,
              response: 'ACCEPTED',
              leftAt: null,
            },
            data: { joinedAt: now },
          });
          return;
        }

        if (
          event.event === 'participant_left' ||
          event.event === 'participant_connection_aborted'
        ) {
          await tx.callParticipant.updateMany({
            where: { callId: call.id, userId: identity, leftAt: null },
            data: { leftAt: now },
          });

          const remaining = await tx.callParticipant.count({
            where: { callId: call.id, leftAt: null },
          });
          if (remaining === 0) {
            await tx.call.updateMany({
              where: { id: call.id, status: 'ACCEPTED' },
              data: { status: 'ENDED', endedAt: now },
            });
          }
        }
      });

      return { received: true, duplicate: false };
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'P2002'
      ) {
        return { received: true, duplicate: true };
      }
      throw error;
    }
  }
}
