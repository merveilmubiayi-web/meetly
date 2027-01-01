import { AdDeliveryService } from './ad-delivery.service';

describe('AdDeliveryService', () => {
  const db = { adImpression: { findFirst: jest.fn(), updateMany: jest.fn() } };
  const ledger = { post: jest.fn() };
  const service = new AdDeliveryService(db as never, ledger as never, { get: jest.fn() } as never);
  const row = (age: number, viewedAt: Date | null = null) => ({
    id: 'i1', campaignId: 'c1', viewerId: 'u1', servedAt: new Date(Date.now() - age), viewedAt,
  });

  beforeEach(() => jest.clearAllMocks());

  it('facture 1 500 micros avec une clé liée à l’impression', async () => {
    db.adImpression.findFirst.mockResolvedValue(row(2_000));
    await service.impression('u1', 'i1');
    expect(ledger.post).toHaveBeenCalledWith(expect.objectContaining({
      idempotencyKey: 'impression:i1',
      legs: expect.arrayContaining([expect.objectContaining({ amountMicros: 1500n })]),
    }));
  });

  it('refuse une impression trop rapide et ne refacture pas', async () => {
    db.adImpression.findFirst.mockResolvedValue(row(100));
    await expect(service.impression('u1', 'i1')).rejects.toThrow('non recevable');
    db.adImpression.findFirst.mockResolvedValue(row(5_000, new Date()));
    await service.impression('u1', 'i1');
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it('partage à parts égales avec le créateur', async () => {
    db.adImpression.findFirst.mockResolvedValue({ ...row(2_000), creatorId: 'u9', creatorMicros: 750n });
    await service.impression('u1', 'i1');
    const [request] = ledger.post.mock.calls[0];
    expect(request.legs.map((leg: { amountMicros: bigint }) => leg.amountMicros)).toEqual([-1500n, 750n, 750n]);
  });
});
