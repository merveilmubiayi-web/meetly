import { ForbiddenException } from '@nestjs/common';
import { CallsService } from './calls.service';

describe('CallsService concurrent call creation protection', () => {
  const tx = {
    $executeRaw: jest.fn(),
    callParticipant: { findFirst: jest.fn() },
    call: { create: jest.fn(), updateMany: jest.fn() },
  };
  const db = {
    user: { findUnique: jest.fn() },
    userBlock: { findFirst: jest.fn() },
    $transaction: jest.fn(),
  };
  let service: CallsService;

  beforeEach(() => {
    jest.clearAllMocks();
    db.user.findUnique.mockResolvedValue({ id: 'user-b' });
    db.userBlock.findFirst.mockResolvedValue(null);
    tx.$executeRaw.mockResolvedValue(0);
    tx.callParticipant.findFirst.mockResolvedValue(null);
    tx.call.create.mockResolvedValue({ id: 'call-1' });
    db.$transaction.mockImplementation(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx));
    service = Reflect.construct(CallsService, [db, {}, { get: jest.fn() }, { emitToUser: jest.fn() }]) as CallsService;
    const servicePrivate = service as unknown as {
      assertSupabaseFriends: (userId: string, otherUserId: string, token?: string) => Promise<void>;
    };
    jest.spyOn(servicePrivate, 'assertSupabaseFriends').mockResolvedValue(undefined);
  });

  it('locks both users in deterministic order before checking and creating a call', async () => {
    await service.create('user-z', 'user-a', 'AUDIO');

    expect(tx.$executeRaw).toHaveBeenCalledTimes(2);
    expect(tx.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(tx.$executeRaw.mock.invocationCallOrder[1]);
    expect(tx.callParticipant.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        userId: { in: ['user-a', 'user-z'] },
        call: { status: { in: ['RINGING', 'ACCEPTED'] } },
      },
    }));
    expect(tx.callParticipant.findFirst.mock.invocationCallOrder[0]).toBeGreaterThan(
      tx.$executeRaw.mock.invocationCallOrder[1],
    );
    expect(db.userBlock.findFirst).toHaveBeenCalledWith({ where: { OR: [
      { blockerId: 'user-z', blockedId: 'user-a' },
      { blockerId: 'user-a', blockedId: 'user-z' },
    ] }, select: { blockerId: true } });
    expect(tx.call.create).toHaveBeenCalledTimes(1);
  });

  it('rejects a second call when either participant already has an active call', async () => {
    tx.callParticipant.findFirst.mockResolvedValue({ callId: 'existing-call' });

    await expect(service.create('user-a', 'user-b', 'VIDEO'))
      .rejects.toBeInstanceOf(ForbiddenException);

    expect(tx.$executeRaw).toHaveBeenCalledTimes(2);
    expect(tx.call.create).not.toHaveBeenCalled();
  });
});
