import { MissionsService } from './missions.service';

describe('MissionsService', () => {
  const tx = {
    $executeRaw: jest.fn(),
    missionParticipation: { findUnique: jest.fn(), count: jest.fn(), create: jest.fn() },
  };
  const db = {
    mission: { findFirst: jest.fn() },
    missionParticipation: { updateMany: jest.fn() },
    $transaction: jest.fn((run: (t: typeof tx) => unknown) => run(tx)),
  };
  const ledger = { post: jest.fn() };
  const env: Record<string, string> = { REWARDS_ENABLED: 'true', REWARDS_ALLOWED_USER_IDS: 'u1' };
  const service = new MissionsService(db as never, ledger as never, { get: (k: string) => env[k] } as never);

  beforeEach(() => {
    jest.clearAllMocks();
    db.mission.findFirst.mockResolvedValue({ id: 'm1', kind: 'QUIZ', correctIndex: 1, rewardMicros: 100_000n, feeMicros: 20_000n, maxParticipants: 1 });
    tx.missionParticipation.findUnique.mockResolvedValue(null);
    tx.missionParticipation.count.mockResolvedValue(0);
    tx.missionParticipation.create.mockImplementation(({ data }) => Promise.resolve({ id: 'p1', ...data }));
  });

  it('ne paie pas une mauvaise réponse', async () => {
    await expect(service.participate('u1', 'm1', { answerIndex: 0 })).resolves.toEqual({ status: 'REJECTED' });
    expect(ledger.post).not.toHaveBeenCalled();
  });

  it('paie une bonne réponse avec une clé unique', async () => {
    await service.participate('u1', 'm1', { answerIndex: 1 });
    expect(ledger.post).toHaveBeenCalledWith(expect.objectContaining({ idempotencyKey: 'mission:p1' }));
  });

  it('refuse au-delà du nombre financé', async () => {
    tx.missionParticipation.count.mockResolvedValue(1);
    await expect(service.participate('u1', 'm1', { answerIndex: 1 })).rejects.toThrow('complète');
  });
});
