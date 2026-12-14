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

  async onModuleDestroy(): Promise<void> {
    if (this.client && this.client.status !== 'end') {
      this.client.disconnect();
    }
  }
}
