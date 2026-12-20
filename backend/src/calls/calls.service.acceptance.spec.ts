import { ForbiddenException } from '@nestjs/common';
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
      assertSupabaseFriends: (userId: string, otherUserId: string, token?: string) => Promise<void>;
    };
    jest.spyOn(servicePrivate, 'assertSupabaseFriends').mockResolvedValue(undefined);

    await service.respond(calleeId, callId, 'ACCEPTED');
    expect(db.userBlock.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { OR: [
      { blockerId: calleeId, blockedId: callerId },
      { blockerId: callerId, blockedId: calleeId },
    ] } }));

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


describe('CallsService friendship authorization', () => {
  const makeService = () => {
    const config = {
      get: jest.fn((key: string) => key === 'SUPABASE_URL' ? 'https://meetly-test.supabase.co' : 'test-anon-key'),
    };
    const service = new CallsService({} as never, {} as never, config as never, { emitToUser: jest.fn() } as never);
    return service as unknown as {
      assertSupabaseFriends: (userId: string, otherUserId: string, token?: string) => Promise<void>;
    };
  };
  const response = (payload: unknown, ok = true) => ({
    ok,
    json: async () => payload,
  }) as Response;

  afterEach(() => jest.restoreAllMocks());

  it('allows a valid Supabase user only when both accepted follow edges exist', async () => {
    const service = makeService();
    jest.spyOn(global, 'fetch')
      .mockResolvedValueOnce(response({ id: 'user-a' }))
      .mockResolvedValueOnce(response({ is_friend: true }));

    await expect(service.assertSupabaseFriends('user-a', 'user-b', 'valid-token')).resolves.toBeUndefined();
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it('rejects calls when the users are not reciprocal friends', async () => {
    const service = makeService();
    jest.spyOn(global, 'fetch')
      .mockResolvedValueOnce(response({ id: 'user-a' }))
      .mockResolvedValueOnce(response({ is_friend: false }));

    await expect(service.assertSupabaseFriends('user-a', 'user-b', 'valid-token'))
      .rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects a Supabase token that belongs to a different user', async () => {
    const service = makeService();
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(response({ id: 'attacker' }));

    await expect(service.assertSupabaseFriends('user-a', 'user-b', 'other-token'))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
});
