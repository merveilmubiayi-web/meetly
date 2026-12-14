import { Injectable } from '@nestjs/common';
import { ThrottlerStorage } from '@nestjs/throttler';
import { createHash } from 'node:crypto';
import { RedisService } from './redis.service';

interface ThrottlerStorageRecord {
  totalHits: number;
  timeToExpire: number;
  isBlocked: boolean;
  timeToBlockExpire: number;
}

interface LocalThrottleRecord {
  totalHits: number;
  expiresAt: number;
  blockedUntil: number;
}

@Injectable()
export class RedisThrottlerStorage implements ThrottlerStorage {
  private static readonly MAX_FALLBACK_ENTRIES = 10_000;
  private readonly fallback = new Map<string, LocalThrottleRecord>();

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
    // a Redis outage instead of failing every HTTP request. This fallback is
    // intentionally process-local and is not a distributed guarantee.
    if (distributed) return distributed;
    return this.incrementLocally(key, ttl, limit, blockDuration);
  }

  private incrementLocally(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
  ): ThrottlerStorageRecord {
    const now = Date.now();
    let record = this.fallback.get(key);

    if (!record) {
      // Bound memory if Redis stays unavailable while many unique clients arrive.
      for (const [entryKey, entry] of this.fallback) {
        if (entry.expiresAt <= now && entry.blockedUntil <= now) {
          this.fallback.delete(entryKey);
        }
      }
      if (this.fallback.size >= RedisThrottlerStorage.MAX_FALLBACK_ENTRIES) {
        const oldestKey = this.fallback.keys().next().value;
        if (oldestKey) this.fallback.delete(oldestKey);
      }
      record = { totalHits: 0, expiresAt: now + ttl, blockedUntil: 0 };
      this.fallback.set(key, record);
    }

    if (record.blockedUntil > now) {
      if (record.expiresAt <= now) {
        record.totalHits = 0;
        record.expiresAt = now + ttl;
      }
      return {
        totalHits: record.totalHits,
        timeToExpire: Math.max(0, Math.ceil((record.expiresAt - now) / 1_000)),
        isBlocked: true,
        timeToBlockExpire: Math.max(0, Math.ceil((record.blockedUntil - now) / 1_000)),
      };
    }

    if (record.blockedUntil > 0 || record.expiresAt <= now) {
      record.totalHits = 0;
      record.expiresAt = now + ttl;
      record.blockedUntil = 0;
    }

    record.totalHits += 1;
    if (record.totalHits > limit) record.blockedUntil = now + blockDuration;

    return {
      totalHits: record.totalHits,
      timeToExpire: Math.max(0, Math.ceil((record.expiresAt - now) / 1_000)),
      isBlocked: record.blockedUntil > now,
      timeToBlockExpire: Math.max(0, Math.ceil((record.blockedUntil - now) / 1_000)),
    };
  }
}
