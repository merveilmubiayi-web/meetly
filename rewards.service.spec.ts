import { RewardsService } from './rewards.service';

describe('RewardsService', () => {
  const db = { rewardSession: { findFirst: jest.fn(), updateMany: jest.fn() } };
  const ledger = { post: jest.fn() };
  const env: Record<string, string> = { REWARDS_ENABLED: 'true', REWARDS_ALLOWED_USER_IDS: 'u1' };
  const service = new RewardsService(db as never, ledger as never, { get: (k: string) => env[k] } as never);
  const session = (age: number) => ({
    id: 's1', campaignId: 'c1', rewardMicros: 20000n, priceMicros: 60000n, completedAt: null,
    startedAt: new Date(Date.now() - age), campaign: { durationSeconds: 10 },
  });

  beforeEach(() => jest.clearAllMocks());

  it('refuse une personne hors liste', async () => {
    await expect(service.complete('u2', 's1')).rejects.toThrow('indisponibles');
  });

  it('refuse un visionnage trop court', async () => {
    db.rewardSession.findFirst.mockResolvedValue(session(3_000));
    await expect(service.complete('u1', 's1')).rejects.toThrow('non recevable');
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it('répartit le prix sans perte, avec une clé unique', async () => {
    db.rewardSession.findFirst.mockResolvedValue(session(11_000));
    await service.complete('u1', 's1');
    const [request] = ledger.post.mock.calls[0];
    expect(request.idempotencyKey).toBe('reward:s1');
    expect(request.legs.reduce((sum: bigint, leg: { amountMicros: bigint }) => sum + leg.amountMicros, 0n)).toBe(0n);
  });
});
