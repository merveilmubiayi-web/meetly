import { CallsService } from './calls.service';

describe('CallsService call expiration', () => {
  const gateway = { emitToUser: jest.fn() };
  const db = {
    call: {
      findMany: jest.fn(),
      updateMany: jest.fn(),
    },
    callParticipant: {
      updateMany: jest.fn(),
    },
  };

  let service: CallsService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new CallsService(db as never, {} as never, {} as never, gateway as never);
  });

  it('marks expired ringing calls as missed and notifies both participants', async () => {
    db.call.findMany.mockResolvedValue([{
      id: 'call-1',
      participants: [{ userId: 'caller-1' }, { userId: 'callee-1' }],
    }]);
    db.call.updateMany.mockResolvedValue({ count: 1 });
    db.callParticipant.updateMany.mockResolvedValue({ count: 2 });

    await service.expireStaleCalls();

    expect(db.call.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'call-1', status: 'RINGING' }),
      data: expect.objectContaining({ status: 'MISSED' }),
    }));
    expect(db.callParticipant.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { callId: 'call-1', leftAt: null },
    }));
    expect(gateway.emitToUser).toHaveBeenCalledTimes(2);
    expect(gateway.emitToUser).toHaveBeenCalledWith('callee-1', 'call:missed', expect.objectContaining({
      callId: 'call-1',
      status: 'MISSED',
    }));
  });

  it('does not emit missed events when another worker already transitioned the call', async () => {
    db.call.findMany.mockResolvedValue([{
      id: 'call-2',
      participants: [{ userId: 'caller-2' }, { userId: 'callee-2' }],
    }]);
    db.call.updateMany.mockResolvedValue({ count: 0 });

    await service.expireStaleCalls();

    expect(db.callParticipant.updateMany).not.toHaveBeenCalled();
    expect(gateway.emitToUser).not.toHaveBeenCalled();
  });
});
