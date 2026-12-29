import { AdsService } from './ads.service';

describe('AdsService', () => {
  const campaign = { id: 'c1', advertiserId: 'a1', budgetMicros: 5_000_000n, status: 'DRAFT', headline: 'Titre' };
  const db = {
    advertiser: { findUnique: jest.fn() },
    adCampaign: { findFirst: jest.fn(), findUnique: jest.fn(), updateMany: jest.fn(), findUniqueOrThrow: jest.fn() },
  };
  const ledger = { post: jest.fn(), balance: jest.fn() };
  const config = { get: jest.fn().mockReturnValue('admin-1') };
  const service = new AdsService(db as never, ledger as never, config as never);

  beforeEach(() => {
    jest.clearAllMocks();
    db.advertiser.findUnique.mockResolvedValue({ id: 'a1' });
    db.adCampaign.findFirst.mockResolvedValue(campaign);
  });

  it('ne soumet pas une campagne que le budget ne couvre pas', async () => {
    ledger.post.mockRejectedValue(new Error('Solde insuffisant'));
    await expect(service.submit('u1', 'c1')).rejects.toThrow('Solde insuffisant');
    expect(db.adCampaign.updateMany).not.toHaveBeenCalled();
  });

  it('réserve le budget avant de changer le statut', async () => {
    ledger.post.mockResolvedValue({ id: 't', replayed: false });
    db.adCampaign.updateMany.mockResolvedValue({ count: 1 });
    db.adCampaign.findUniqueOrThrow.mockResolvedValue({ ...campaign, status: 'PENDING_REVIEW' });
    await expect(service.submit('u1', 'c1')).resolves.toMatchObject({ status: 'PENDING_REVIEW', budgetMicros: '5000000' });
    expect(ledger.post.mock.invocationCallOrder[0]).toBeLessThan(db.adCampaign.updateMany.mock.invocationCallOrder[0]);
  });

  it('refuse l’examen à un non administrateur', async () => {
    await expect(service.review('u1', 'c1', 'APPROVED')).rejects.toThrow('administrateurs');
  });
});
