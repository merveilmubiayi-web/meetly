import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { CreateStoryDto } from './dto/create-story.dto';

const storyAuthorFields = {
  id: true,
  displayName: true,
  username: true,
  avatarUrl: true,
  isVerified: true,
} as const;

@Injectable()
export class StoriesService {
  constructor(private readonly database: DatabaseService) {}

  private parseLimit(rawLimit?: string): number {
    const limit = rawLimit === undefined ? 20 : Number(rawLimit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
      throw new BadRequestException('Limit must be an integer between 1 and 50');
    }
    return limit;
  }

  private visibleWhere(viewerId: string) {
    return {
      expiresAt: { gt: new Date() },
      OR: [
        { authorId: viewerId },
        {
          AND: [
            {
              OR: [
                { visibility: 'PUBLIC' as const, author: { isPublic: true } },
                {
                  author: {
                    followers: {
                      some: { followerId: viewerId, status: 'ACCEPTED' as const },
                    },
                  },
                },
              ],
            },
            {
              NOT: [
                { author: { blocksInitiated: { some: { blockedId: viewerId } } } },
                { author: { blocksReceived: { some: { blockerId: viewerId } } } },
              ],
            },
          ],
        },
      ],
    };
  }

  private async assertVisible(viewerId: string, storyId: string) {
    const story = await this.database.story.findFirst({
      where: { id: storyId, ...this.visibleWhere(viewerId) },
      select: { id: true, authorId: true },
    });
    if (!story) throw new NotFoundException('Story not found');
    return story;
  }

  async create(authorId: string, input: CreateStoryDto) {
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    return this.database.story.create({
      data: {
        authorId,
        mediaUrl: input.mediaUrl,
        mediaType: input.mediaType,
        caption: input.caption?.trim() ?? '',
        visibility: input.visibility ?? 'PUBLIC',
        createdAt: now,
        expiresAt,
      },
      select: {
        id: true,
        mediaUrl: true,
        mediaType: true,
        caption: true,
        visibility: true,
        createdAt: true,
        expiresAt: true,
        author: { select: storyAuthorFields },
      },
    });
  }

  async feed(viewerId: string, cursor?: string, rawLimit?: string) {
    const limit = this.parseLimit(rawLimit);
    if (cursor) {
      const exists = await this.database.story.findFirst({
        where: { id: cursor, ...this.visibleWhere(viewerId) },
        select: { id: true },
      });
      if (!exists) throw new BadRequestException('Invalid story cursor');
    }
    const rows = await this.database.story.findMany({
      where: this.visibleWhere(viewerId),
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      take: limit + 1,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        mediaUrl: true,
        mediaType: true,
        caption: true,
        visibility: true,
        createdAt: true,
        expiresAt: true,
        author: { select: storyAuthorFields },
        _count: { select: { views: true } },
        views: { where: { viewerId }, select: { viewerId: true } },
      },
    });
    const hasMore = rows.length > limit;
    const items = rows.slice(0, limit).map(({ views, ...story }) => ({
      ...story,
      viewedByMe: views.length > 0,
    }));
    return { items, nextCursor: hasMore ? items[items.length - 1]?.id ?? null : null };
  }

  async view(viewerId: string, storyId: string) {
    const story = await this.assertVisible(viewerId, storyId);
    if (story.authorId === viewerId) return { viewed: false, ownStory: true };
    await this.database.storyView.upsert({
      where: { storyId_viewerId: { storyId, viewerId } },
      create: { storyId, viewerId },
      update: { viewedAt: new Date() },
    });
    return { viewed: true, ownStory: false };
  }

  async delete(authorId: string, storyId: string) {
    const result = await this.database.story.deleteMany({
      where: { id: storyId, authorId },
    });
    if (!result.count) throw new NotFoundException('Story not found');
    return { deleted: true };
  }
}
