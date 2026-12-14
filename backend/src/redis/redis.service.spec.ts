import { ConfigService } from '@nestjs/config';
import { RedisService } from './redis.service';

describe('RedisService', () => {
  it('reports Redis as not configured without a URL', async () => {
    const service = new RedisService({
      get: () => undefined,
    } as unknown as ConfigService);

    expect(service.isConfigured()).toBe(false);
    expect(await service.checkConnection()).toBe(false);
    await service.onModuleDestroy();
  });
  it('executes the atomic Redis rate-limit script and maps its record', async () => {
    const service = new RedisService({
      get: () => 'redis://localhost:6379',
    } as unknown as ConfigService);
    const evalMock = jest.fn().mockResolvedValue([6, 30_000, 1, 60_000]);
    (service as unknown as { client: { eval: jest.Mock; status: string; disconnect: jest.Mock } }).client = {
      eval: evalMock,
      status: 'ready',
      disconnect: jest.fn(),
    } as never;

    await expect(service.incrementRateLimit('hashed-client-key', 60_000, 5, 60_000))
      .resolves.toEqual({
        totalHits: 6,
        timeToExpire: 30,
        isBlocked: true,
        timeToBlockExpire: 60,
      });

    expect(evalMock).toHaveBeenCalledWith(
      expect.stringContaining("redis.call('INCR'"),
      2,
      'meetly:ratelimit:hashed-client-key',
      'meetly:ratelimit:hashed-client-key:blocked',
      '60000',
      '5',
      '60000',
    );
    await service.onModuleDestroy();
  });

});
