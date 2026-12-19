import { CallsService } from './calls.service';

describe('CallsService accepted call access', () => {
  it('marks the caller as accepted so both participants can obtain LiveKit tokens', async () => {
    const callerId = 'caller-1';
    const calleeId = 'callee-1';
    const callId = 'call-1';
    const gateway = { emitToUser: jest.fn() };
    const tx = {
      call: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUnique: jest.fn().mockResolvedValue({
          id: callId,
          status: 'ACCEPTED',
          participants: [{ userId: callerId }, { userId: calleeId }],
        }),
      },
      callParticipant: {
        update: jest.fn().mockResolvedValue({}),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const db = {
      callParticipant: {
        findUnique: jest.fn().mockResolvedValue({
          userId: calleeId,
          call: {
            id: callId,
            status: 'RINGING',
            expiresAt: new Date(Date.now() + 30_000),
            startedById: callerId,
          },
        }),
      },
      userBlock: { findFirst: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
    };
    const service = new CallsService(
      db as never,
      {} as never,
      { get: jest.fn() } as never,
      gateway as never,
    );
    const servicePrivate = service as unknown as {
      assertSupabaseNotBlocked: (userId: string, otherUserId: string, token?: string) => Promise<void>;
      assertSupabaseFriends: (userId: string, otherUserId: string, token?: string) => Promise<void>;
    };
    jest.spyOn(servicePrivate, 'assertSupabaseNotBlocked').mockResolvedValue(undefined);
    jest.spyOn(servicePrivate, 'assertSupabaseFriends').mockResolvedValue(undefined);

    await service.respond(calleeId, callId, 'ACCEPTED');

    expect(tx.callParticipant.updateMany).toHaveBeenCalledWith({
      where: { callId, userId: callerId, response: 'PENDING' },
      data: { response: 'ACCEPTED' },
    });
    expect(gateway.emitToUser).toHaveBeenCalledWith(callerId, 'call:accepted', expect.objectContaining({
      callId,
      status: 'ACCEPTED',
    }));
  });
});
