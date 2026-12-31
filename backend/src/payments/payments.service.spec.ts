import { PaymentsService } from './payments.service';

describe('PaymentsService', () => {
  const db = {
    payment: { findUnique: jest.fn(), create: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
    user: { findUnique: jest.fn() },
  };
  const ledger = { post: jest.fn() };
  const provider = { ready: jest.fn(), collect: jest.fn(), payout: jest.fn(), parseWebhook: jest.fn() };
  const env: Record<string, string> = { PAYMENTS_ENABLED: 'true' };
  const service = new PaymentsService(db as never, ledger as never, { get: (k: string) => env[k] } as never, provider as never);
  const dto = { clientKey: 'abcdefgh', amountCents: 1000, phone: '+243000000000' };
  const payment = { id: 'p1', userId: 'u1', purpose: 'PAYOUT', amountMicros: 10_000_000n, status: 'PENDING', phone: dto.phone };

  beforeEach(() => jest.resetAllMocks());

  it('n’enregistre rien tant qu’aucun prestataire n’est branché', async () => {
    provider.ready.mockReturnValue(false);
    await expect(service.payout('u1', dto)).rejects.toThrow('prestataire');
    expect(db.payment.create).not.toHaveBeenCalled();
  });

  it('ne rembourse pas un retrait dont l’issue est inconnue', async () => {
    provider.ready.mockReturnValue(true);
    db.payment.create.mockResolvedValue(payment);
    provider.payout.mockRejectedValue(new Error('délai dépassé'));
    await expect(service.payout('u1', dto)).rejects.toThrow('délai');
    expect(ledger.post).toHaveBeenCalledTimes(1);
    expect(db.payment.update).not.toHaveBeenCalled();
  });

  it('refuse une notification au montant différent', async () => {
    provider.parseWebhook.mockResolvedValue({ reference: 'p1', amountMicros: 1n, success: true });
    db.payment.findUnique.mockResolvedValue(payment);
    await expect(service.webhook({}, {})).rejects.toThrow('Montant différent');
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it('partage un cadeau à 70 / 30', async () => {
    db.user.findUnique.mockResolvedValue({ id: 'c1' });
    await service.gift('u1', 'abcdefgh', 'c1', 'coeur');
    const [request] = ledger.post.mock.calls[0];
    expect(request.legs.map((l: { amountMicros: bigint }) => l.amountMicros)).toEqual([-500_000n, 350_000n, 150_000n]);
  });
});
