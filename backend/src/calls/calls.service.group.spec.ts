import { CallsService } from './calls.service';

describe('CallsService appels à plusieurs', () => {
  const gateway = { emitToUser: jest.fn() };
  const db = {
    callParticipant: { findUnique: jest.fn(), count: jest.fn(), updateMany: jest.fn() },
    $transaction: jest.fn(),
  };
  const service = new CallsService(db as never, {} as never, {} as never, gateway as never);
  const member = { response: 'ACCEPTED', leftAt: null, call: { status: 'ACCEPTED', startedById: 'a', type: 'AUDIO' } };

  beforeEach(() => jest.clearAllMocks());

  it('laisse l’appel ouvert quand une personne part à trois', async () => {
    db.callParticipant.findUnique.mockResolvedValue(member);
    db.callParticipant.count.mockResolvedValue(2);
    db.callParticipant.updateMany.mockResolvedValue({ count: 1 });
    await service.finish('b', 'call', 'ENDED');
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(gateway.emitToUser).toHaveBeenCalledTimes(1);
    expect(gateway.emitToUser).toHaveBeenCalledWith('b', 'call:ended', expect.objectContaining({ callId: 'call' }));
  });

  it('réserve l’ajout à l’auteur de l’appel', async () => {
    db.callParticipant.findUnique.mockResolvedValue(member);
    await expect(service.invite('b', 'call', 'c')).rejects.toThrow('Only the caller can add people');
  });
});
