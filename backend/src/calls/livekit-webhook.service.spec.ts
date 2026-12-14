import { UnauthorizedException } from '@nestjs/common';
import { LiveKitWebhookService } from './livekit-webhook.service';

describe('LiveKitWebhookService', () => {
  const config = { get: jest.fn((key: string) => ({
    LIVEKIT_API_KEY: 'test-api-key',
    LIVEKIT_API_SECRET: 'test-api-secret-that-is-long-enough',
  }[key])) };
  const tx = {
    liveKitWebhookEvent: { create: jest.fn() },
    call: { findUnique: jest.fn(), updateMany: jest.fn() },
    callParticipant: { updateMany: jest.fn(), count: jest.fn() },
  };
  const db = {
    $transaction: jest.fn(async (callback: (client: typeof tx) => Promise<void>) => callback(tx)),
  };
  let service: LiveKitWebhookService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new LiveKitWebhookService(config as never, db as never);
    tx.liveKitWebhookEvent.create.mockResolvedValue({});
    tx.call.findUnique.mockResolvedValue({ id: 'call-1', status: 'ACCEPTED' });
    tx.call.updateMany.mockResolvedValue({ count: 1 });
    tx.callParticipant.updateMany.mockResolvedValue({ count: 1 });
    tx.callParticipant.count.mockResolvedValue(0);
  });

  it('rejects invalid signatures before touching the database', async () => {
    await expect(service.receive('{"id":"evt-1","event":"room_finished"}', 'Bearer invalid'))
      .rejects.toBeInstanceOf(UnauthorizedException);
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it('records a room_finished event and ends only active calls', async () => {
    await service.processEvent({
      id: 'evt-room-finished',
      event: 'room_finished',
      room: { name: 'meetly-room-1' },
    });

    expect(tx.liveKitWebhookEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        eventId: 'evt-room-finished',
        event: 'room_finished',
        roomName: 'meetly-room-1',
      }),
    });
    expect(tx.call.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'call-1', status: { in: ['RINGING', 'ACCEPTED'] } },
      data: expect.objectContaining({ status: 'ENDED' }),
    }));
    expect(tx.callParticipant.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { callId: 'call-1', leftAt: null },
    }));
  });

  it('ends a call when its last participant leaves', async () => {
    await service.processEvent({
      id: 'evt-last-leave',
      event: 'participant_left',
      room: { name: 'meetly-room-1' },
      participant: { identity: 'user-2' },
    });

    expect(tx.callParticipant.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { callId: 'call-1', userId: 'user-2', leftAt: null },
    }));
    expect(tx.call.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'call-1', status: 'ACCEPTED' },
      data: expect.objectContaining({ status: 'ENDED' }),
    }));
  });

  it('acknowledges duplicate event IDs without applying them twice', async () => {
    tx.liveKitWebhookEvent.create.mockRejectedValueOnce({ code: 'P2002' });

    await expect(service.processEvent({
      id: 'evt-duplicate',
      event: 'room_finished',
      room: { name: 'meetly-room-1' },
    })).resolves.toEqual({ received: true, duplicate: true });

    expect(tx.call.findUnique).not.toHaveBeenCalled();
  });
});
