import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';

@Injectable()
export class RelationshipsService {
  constructor(private readonly database: DatabaseService) {}

  private async assertNoBlock(a: string, b: string) {
    const block = await this.database.userBlock.findFirst({
      where: { OR: [{ blockerId: a, blockedId: b }, { blockerId: b, blockedId: a }] },
      select: { blockerId: true },
    });
    if (block) throw new NotFoundException('User not found');
  }

  async follow(followerId: string, followingId: string) {
    if (followerId === followingId) throw new BadRequestException('You cannot follow yourself');
    const target = await this.database.user.findUnique({ where: { id: followingId }, select: { id: true, isPublic: true } });
    if (!target) throw new NotFoundException('User not found');
    await this.assertNoBlock(followerId, followingId);
    const status = target.isPublic ? 'ACCEPTED' : 'PENDING';
    return this.database.follow.upsert({
      where: { followerId_followingId: { followerId, followingId } },
      create: { followerId, followingId, status },
      update: {},
      select: { followerId: true, followingId: true, status: true, createdAt: true },
    });
  }

  async unfollow(followerId: string, followingId: string) {
    await this.database.follow.deleteMany({ where: { followerId, followingId } });
    return { following: false };
  }

  async block(blockerId: string, blockedId: string) {
    if (blockerId === blockedId) throw new BadRequestException('You cannot block yourself');
    const target = await this.database.user.findUnique({ where: { id: blockedId }, select: { id: true } });
    if (!target) throw new NotFoundException('User not found');
    await this.database.$transaction([
      this.database.follow.deleteMany({ where: { OR: [
        { followerId: blockerId, followingId: blockedId },
        { followerId: blockedId, followingId: blockerId },
      ] } }),
      this.database.userBlock.upsert({
        where: { blockerId_blockedId: { blockerId, blockedId } },
        create: { blockerId, blockedId }, update: {},
      }),
    ]);
    return { blocked: true };
  }

  async unblock(blockerId: string, blockedId: string) {
    await this.database.userBlock.deleteMany({ where: { blockerId, blockedId } });
    return { blocked: false };
  }

  async list(userId: string, direction: 'followers' | 'following', cursor?: string, rawLimit?: string) {
    const limit = rawLimit === undefined ? 20 : Number(rawLimit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
      throw new BadRequestException('Limit must be an integer between 1 and 50');
    }

    if (direction === 'followers') {
      const rows = await this.database.follow.findMany({
        where: { followingId: userId, status: 'ACCEPTED' },
        ...(cursor ? { cursor: { followerId_followingId: { followerId: cursor, followingId: userId } }, skip: 1 } : {}),
        take: limit + 1,
        orderBy: [{ createdAt: 'desc' }, { followerId: 'asc' }],
        select: { follower: { select: { id: true, displayName: true, username: true, avatarUrl: true, isVerified: true } } },
      });
      const hasMore = rows.length > limit;
      const items = rows.slice(0, limit).map((row) => row.follower);
      return { items, nextCursor: hasMore ? items[items.length - 1]?.id ?? null : null };
    }

    const rows = await this.database.follow.findMany({
      where: { followerId: userId, status: 'ACCEPTED' },
      ...(cursor ? { cursor: { followerId_followingId: { followerId: userId, followingId: cursor } }, skip: 1 } : {}),
      take: limit + 1,
      orderBy: [{ createdAt: 'desc' }, { followingId: 'asc' }],
      select: { following: { select: { id: true, displayName: true, username: true, avatarUrl: true, isVerified: true } } },
    });
    const hasMore = rows.length > limit;
    const items = rows.slice(0, limit).map((row) => row.following);
    return { items, nextCursor: hasMore ? items[items.length - 1]?.id ?? null : null };
  }
}
