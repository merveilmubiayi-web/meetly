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
});
