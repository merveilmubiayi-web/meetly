import { AD_CREATOR_BPS, GIFT_CREATOR_BPS, PostRequest, requestHash, splitShare, validatePost } from './ledger.rules';

const adv = { kind: 'ADVERTISER_BUDGET' as const, ownerKey: 'a', currency: 'USD' };
const rev = { kind: 'PLATFORM_REVENUE' as const, ownerKey: 'platform', currency: 'USD' };
const req = (x: bigint, y: bigint): PostRequest => ({
  idempotencyKey: 'k', type: 'REWARD_CREDIT', source: 'test',
  legs: [{ account: adv, amountMicros: x }, { account: rev, amountMicros: y }],
});

describe('règles du registre', () => {
  it('partage sans perdre un micro', () => {
    expect(splitShare(40001n, AD_CREATOR_BPS)).toEqual({ creator: 20000n, platform: 20001n });
    expect(splitShare(1000000n, GIFT_CREATOR_BPS)).toEqual({ creator: 700000n, platform: 300000n });
  });
  it('refuse une somme non nulle ou un montant nul', () => {
    expect(() => validatePost(req(-5n, 4n))).toThrow();
    expect(() => validatePost(req(0n, 0n))).toThrow();
    expect(() => validatePost(req(-5n, 5n))).not.toThrow();
  });
  it('donne la même empreinte quel que soit l’ordre', () => {
    const a = req(-5n, 5n);
    expect(requestHash({ ...a, legs: [...a.legs].reverse() })).toBe(requestHash(a));
    expect(requestHash(req(-6n, 6n))).not.toBe(requestHash(a));
  });
});
