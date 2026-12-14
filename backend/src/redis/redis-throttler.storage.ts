import { Injectable, OnApplicationShutdown } from '@nestjs/common';
import {
  ThrottlerStorage,
  ThrottlerStorageRecord,
  ThrottlerStorageService,
} from '@nestjs/throttler';
import { createHash } from 'node:crypto';
import { RedisService } from './redis.service';

@Injectable()
export class RedisThrottlerStorage implements ThrottlerStorage, OnApplicationShutdown {
  private readonly fallback = new ThrottlerStorageService();

  constructor(private readonly redis: RedisService) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    // Hash tracker data so raw IP addresses or other identifiers are not
    // exposed in Redis key names. Include the named throttler for isolation.
    const redisKey = createHash('sha256')
      .update(`${throttlerName}:${key}`)
      .digest('hex');

    const distributed = await this.redis.incrementRateLimit(
      redisKey,
      ttl,
      limit,
      blockDuration,
    );

    // Redis is optional infrastructure. Preserve rate limiting locally during
    // a Redis outage instead of failing every HTTP request.
    if (distributed) return distributed;
    return this.fallback.increment(key, ttl, limit, blockDuration, throttlerName);
  }

  onApplicationShutdown(): void {
    this.fallback.onApplicationShutdown();
  }
}
