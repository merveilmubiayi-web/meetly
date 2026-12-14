import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly client?: Redis;

  constructor(config: ConfigService) {
    const url = config.get<string>('REDIS_URL');
    if (url) {
      this.client = new Redis(url, {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
        connectTimeout: 3_000,
        retryStrategy: () => null,
      });
      // Connection failures are handled by the cache methods and health check.
      this.client.on('error', () => undefined);
    }
  }

  isConfigured(): boolean {
    return Boolean(this.client);
  }

  async checkConnection(): Promise<boolean> {
    if (!this.client) return false;
    try {
      if (this.client.status === 'wait') await this.client.connect();
      return (await this.client.ping()) === 'PONG';
    } catch {
      return false;
    }
  }

  async getJson<T>(key: string): Promise<T | null> {
    if (!this.client) return null;
    try {
      const value = await this.client.get(key);
      return value === null ? null : (JSON.parse(value) as T);
    } catch {
      // Redis is an optional cache: a cache outage must not break the API.
      return null;
    }
  }

  async setJson(key: string, value: unknown, ttlSeconds: number): Promise<boolean> {
    if (!this.client || !Number.isInteger(ttlSeconds) || ttlSeconds < 1) return false;
    try {
      const serialized = JSON.stringify(value);
      if (serialized === undefined) return false;
      await this.client.set(key, serialized, 'EX', ttlSeconds);
      return true;
    } catch {
      return false;
    }
  }

  async deleteKey(key: string): Promise<void> {
    if (!this.client) return;
    try {
      await this.client.del(key);
    } catch {
      // Cache invalidation is best-effort; PostgreSQL remains authoritative.
    }
  }


  async incrementRateLimit(
    key: string,
    ttlMilliseconds: number,
    limit: number,
    blockDurationMilliseconds: number,
  ): Promise<{
    totalHits: number;
    timeToExpire: number;
    isBlocked: boolean;
    timeToBlockExpire: number;
  } | null> {
    if (
      !this.client ||
      !Number.isInteger(ttlMilliseconds) ||
      ttlMilliseconds < 1 ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      !Number.isInteger(blockDurationMilliseconds) ||
      blockDurationMilliseconds < 1
    ) {
      return null;
    }

    // One Lua transaction keeps hit counting, expiry, and blocking atomic
    // across every API instance sharing this Redis deployment.
    const script = `
      local blockTtl = redis.call('PTTL', KEYS[2])
      if blockTtl > 0 then
        local hits = tonumber(redis.call('GET', KEYS[1]) or '0')
        local counterTtl = redis.call('PTTL', KEYS[1])
        return { hits, math.max(counterTtl, 0), 1, blockTtl }
      end

      if redis.call('EXISTS', KEYS[2]) == 1 then
        redis.call('DEL', KEYS[1], KEYS[2])
      end

      local hits = redis.call('INCR', KEYS[1])
      if hits == 1 then
        redis.call('PEXPIRE', KEYS[1], ARGV[1])
      end

      local counterTtl = redis.call('PTTL', KEYS[1])
      local blocked = 0
      local timeToBlockExpire = 0
      if hits > tonumber(ARGV[2]) then
        redis.call('SET', KEYS[2], '1', 'PX', ARGV[3])
        blocked = 1
        timeToBlockExpire = tonumber(ARGV[3])
      end

      return { hits, math.max(counterTtl, 0), blocked, timeToBlockExpire }
    `;

    try {
      const result = (await this.client.eval(
        script,
        2,
        `meetly:ratelimit:${key}`,
        `meetly:ratelimit:${key}:blocked`,
        String(ttlMilliseconds),
        String(limit),
        String(blockDurationMilliseconds),
      )) as [number, number, number, number];
      if (!Array.isArray(result) || result.length !== 4) return null;
      return {
        totalHits: Number(result[0]),
        timeToExpire: Math.max(0, Math.ceil(Number(result[1]) / 1_000)),
        isBlocked: Number(result[2]) === 1,
        timeToBlockExpire: Math.max(0, Math.ceil(Number(result[3]) / 1_000)),
      };
    } catch {
      // The storage adapter falls back to per-instance memory if Redis is down.
      return null;
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client && this.client.status !== 'end') {
      this.client.disconnect();
    }
  }
}
