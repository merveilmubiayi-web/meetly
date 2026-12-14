import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { RedisService } from '../redis/redis.service';
import { UpdateProfileDto } from './dto/update-profile.dto';

const PUBLIC_PROFILE_CACHE_TTL_SECONDS = 60;
const publicProfileCacheKey = (username: string) =>
  `meetly:cache:public-profile:${username.toLowerCase()}`;

@Injectable()
export class ProfilesService {
  constructor(
    private readonly database: DatabaseService,
    private readonly redis: RedisService,
  ) {}

  async getMe(userId: string) {
    const user = await this.database.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        displayName: true,
        username: true,
        phoneNumber: true,
        avatarUrl: true,
        coverUrl: true,
        bio: true,
        region: true,
        isPublic: true,
        isVerified: true,
        language: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    if (!user) throw new NotFoundException('Profile not found');
    return user;
  }

  async getPublicProfile(username: string) {
    const normalizedUsername = username.toLowerCase();
    const cacheKey = publicProfileCacheKey(normalizedUsername);
    // PostgreSQL is authoritative for visibility. Check it before trusting Redis,
    // so a stale cache entry can never expose a profile made private or deleted.
    const visibility = await this.database.user.findUnique({
      where: { username: normalizedUsername },
      select: { id: true, isPublic: true },
    });
    if (!visibility?.isPublic) throw new NotFoundException('Profile not found');

    const cached = await this.redis.getJson<{
      isPublic: boolean;
      [key: string]: unknown;
    }>(cacheKey);
    if (cached?.isPublic) return cached;

    const user = await this.database.user.findUnique({
      where: { username: normalizedUsername },
      select: {
        id: true,
        displayName: true,
        username: true,
        avatarUrl: true,
        coverUrl: true,
        bio: true,
        region: true,
        isPublic: true,
        isVerified: true,
        createdAt: true,
      },
    });
    if (!user || !user.isPublic) throw new NotFoundException('Profile not found');

    // Only public, explicitly selected fields are cached. Private profiles and
    // authenticated profile data are never written to Redis.
    await this.redis.setJson(cacheKey, user, PUBLIC_PROFILE_CACHE_TTL_SECONDS);
    return user;
  }

  async update(userId: string, input: UpdateProfileDto) {
    const previous = await this.database.user.findUnique({
      where: { id: userId },
      select: { username: true },
    });
    const data = {
      ...input,
      ...(input.displayName !== undefined
        ? { displayName: input.displayName.trim() }
        : {}),
      ...(input.username !== undefined
        ? { username: input.username.trim().toLowerCase() }
        : {}),
      ...(input.bio !== undefined ? { bio: input.bio.trim() } : {}),
      ...(input.region !== undefined ? { region: input.region.trim() } : {}),
      ...(input.phoneNumber !== undefined
        ? { phoneNumber: input.phoneNumber.trim() }
        : {}),
    };
    try {
      await this.database.user.update({ where: { id: userId }, data });
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Username is already in use');
      }
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'P2025'
      ) {
        throw new NotFoundException('Profile not found');
      }
      throw error;
    }

    if (previous?.username) {
      await this.redis.deleteKey(publicProfileCacheKey(previous.username));
    }
    const nextUsername = data.username ?? previous?.username;
    if (nextUsername) {
      await this.redis.deleteKey(publicProfileCacheKey(nextUsername));
    }
    return this.getMe(userId);
  }
}
