import { RedisThrottlerStorage } from './redis-throttler.storage';

describe('RedisThrottlerStorage', () => {
  it('uses the shared Redis counter with a hashed key', async () => {
    const record = {
      totalHits: 2,
      timeToExpire: 42,
      isBlocked: false,
      timeToBlockExpire: 0,
    };
    const redis = {
      incrementRateLimit: jest.fn().mockResolvedValue(record),
    };
    const storage = new RedisThrottlerStorage(redis as never);

    await expect(
      storage.increment('auth:login:192.0.2.10', 60_000, 5, 60_000, 'auth'),
    ).resolves.toEqual(record);

    const [key, ttl, limit, blockDuration] = redis.incrementRateLimit.mock.calls[0];
    expect(key).toMatch(/^[a-f0-9]{64}$/);
    expect(key).not.toContain('192.0.2.10');
    expect([ttl, limit, blockDuration]).toEqual([60_000, 5, 60_000]);
  });

  it('falls back to local throttler storage when Redis is unavailable', async () => {
    const redis = {
      incrementRateLimit: jest.fn().mockResolvedValue(null),
    };
    const storage = new RedisThrottlerStorage(redis as never);

    const first = await storage.increment('auth:login:client', 60_000, 1, 60_000, 'auth');
    const second = await storage.increment('auth:login:client', 60_000, 1, 60_000, 'auth');

    expect(first.isBlocked).toBe(false);
    expect(second.isBlocked).toBe(true);
    expect(second.totalHits).toBe(2);
  });
  it('keeps the block active beyond the counter window and resets after the block expires', async () => {
    jest.useFakeTimers();
    const redis = { incrementRateLimit: jest.fn().mockResolvedValue(null) };
    const storage = new RedisThrottlerStorage(redis as never);

    await storage.increment('client', 1_000, 1, 5_000, 'auth');
    const blocked = await storage.increment('client', 1_000, 1, 5_000, 'auth');
    expect(blocked.isBlocked).toBe(true);

    jest.advanceTimersByTime(1_500);
    const stillBlocked = await storage.increment('client', 1_000, 1, 5_000, 'auth');
    expect(stillBlocked.isBlocked).toBe(true);

    jest.advanceTimersByTime(3_500);
    const afterBlock = await storage.increment('client', 1_000, 1, 5_000, 'auth');
    expect(afterBlock).toMatchObject({ totalHits: 1, isBlocked: false });

    jest.useRealTimers();
  });

});
