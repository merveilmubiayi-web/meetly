import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { CreatePostDto } from './dto/create-post.dto';

const authorFields = {
  id: true,
  displayName: true,
  username: true,
  avatarUrl: true,
  isVerified: true,
} as const;

@Injectable()
export class PostsService {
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
      deletedAt: null,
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

  private async assertVisible(viewerId: string, postId: string) {
    const post = await this.database.post.findFirst({
      where: { id: postId, ...this.visibleWhere(viewerId) },
      select: { id: true, authorId: true },
    });
    if (!post) throw new NotFoundException('Post not found');
    return post;
  }

  async create(authorId: string, input: CreatePostDto) {
    const text = input.text?.trim() ?? '';
    const media = input.media ?? [];
    if (!text && media.length === 0) {
      throw new BadRequestException('A post must contain text or at least one media item');
    }
    return this.database.post.create({
      data: {
        authorId,
        text,
        visibility: input.visibility ?? 'PUBLIC',
        media: {
          create: media.map((item, position) => ({
            url: item.url,
            mediaType: item.type,
            position,
          })),
        },
        hashtags: {
          create: [...new Set((input.hashtags ?? []).map((tag) => tag.toLowerCase()))].map((name) => ({
            hashtag: { connectOrCreate: { where: { name }, create: { name } } },
          })),
        },
      },
      select: {
        id: true,
        text: true,
        visibility: true,
        createdAt: true,
        author: { select: authorFields },
        media: { select: { id: true, url: true, mediaType: true, position: true } },
        hashtags: { select: { hashtag: { select: { name: true } } } },
        hashtags: { select: { hashtag: { select: { name: true } } } },
        _count: { select: { comments: { where: { deletedAt: null } }, reactions: true } },
      },
    });
  }

  async feed(viewerId: string, cursor?: string, rawLimit?: string) {
    const limit = this.parseLimit(rawLimit);
    if (cursor) {
      const exists = await this.database.post.findFirst({
        where: { id: cursor, ...this.visibleWhere(viewerId) },
        select: { id: true },
      });
      if (!exists) throw new BadRequestException('Invalid feed cursor');
    }
    const rows = await this.database.post.findMany({
      where: this.visibleWhere(viewerId),
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      take: limit + 1,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        text: true,
        visibility: true,
        createdAt: true,
        author: { select: authorFields },
        media: { select: { id: true, url: true, mediaType: true, position: true } },
        _count: { select: { comments: true, reactions: true } },
        reactions: { where: { userId: viewerId, type: 'LIKE' }, select: { userId: true } },
        bookmarks: { where: { userId: viewerId }, select: { userId: true } },
      },
    });
    const hasMore = rows.length > limit;
    const items = rows.slice(0, limit).map(({ reactions, bookmarks, ...post }) => ({
      ...post,
      likedByMe: reactions.length > 0,
      bookmarkedByMe: bookmarks.length > 0,
    }));
    return { items, nextCursor: hasMore ? items[items.length - 1]?.id ?? null : null };
  }

  async get(viewerId: string, postId: string) {
    await this.assertVisible(viewerId, postId);
    const post = await this.database.post.findUnique({
      where: { id: postId },
      select: {
        id: true,
        text: true,
        visibility: true,
        createdAt: true,
        author: { select: authorFields },
        media: { select: { id: true, url: true, mediaType: true, position: true } },
        _count: { select: { comments: true, reactions: true } },
        reactions: { where: { userId: viewerId, type: 'LIKE' }, select: { userId: true } },
        bookmarks: { where: { userId: viewerId }, select: { userId: true } },
      },
    });
    if (!post) throw new NotFoundException('Post not found');
    const { reactions, bookmarks, ...safePost } = post;
    return { ...safePost, likedByMe: reactions.length > 0, bookmarkedByMe: bookmarks.length > 0 };
  }

  async delete(authorId: string, postId: string) {
    const result = await this.database.post.updateMany({
      where: { id: postId, authorId, deletedAt: null },
      data: { deletedAt: new Date() },
    });
    if (result.count === 0) throw new NotFoundException('Post not found');
    return { deleted: true };
  }

  async comments(viewerId: string, postId: string, cursor?: string, rawLimit?: string) {
    await this.assertVisible(viewerId, postId);
    const limit = this.parseLimit(rawLimit);
    if (cursor) {
      const exists = await this.database.comment.findFirst({
        where: { id: cursor, postId, deletedAt: null },
        select: { id: true },
      });
      if (!exists) throw new BadRequestException('Invalid comment cursor');
    }
    const rows = await this.database.comment.findMany({
      where: {
        postId,
        deletedAt: null,
        author: {
          blocksInitiated: { none: { blockedId: viewerId } },
          blocksReceived: { none: { blockerId: viewerId } },
        },
      },
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      take: limit + 1,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        text: true,
        createdAt: true,
        author: { select: authorFields },
      },
    });
    const hasMore = rows.length > limit;
    const items = rows.slice(0, limit);
    return { items, nextCursor: hasMore ? items[items.length - 1]?.id ?? null : null };
  }

  async comment(authorId: string, postId: string, rawText: string) {
    await this.assertVisible(authorId, postId);
    const text = rawText.trim();
    if (!text) throw new BadRequestException('Comment cannot be empty');
    return this.database.comment.create({
      data: { postId, authorId, text },
      select: {
        id: true,
        text: true,
        createdAt: true,
        author: { select: authorFields },
      },
    });
  }

  async deleteComment(userId: string, postId: string, commentId: string) {
    await this.assertVisible(userId, postId);
    const result = await this.database.comment.updateMany({
      where: { id: commentId, postId, authorId: userId, deletedAt: null },
      data: { deletedAt: new Date() },
    });
    if (!result.count) throw new NotFoundException('Comment not found');
    return { deleted: true };
  }

  async like(userId: string, postId: string) {
    await this.assertVisible(userId, postId);
    await this.database.postReaction.upsert({
      where: { postId_userId_type: { postId, userId, type: 'LIKE' } },
      create: { postId, userId, type: 'LIKE' },
      update: {},
    });
    return { liked: true };
  }

  async unlike(userId: string, postId: string) {
    await this.assertVisible(userId, postId);
    await this.database.postReaction.deleteMany({
      where: { postId, userId, type: 'LIKE' },
    });
    return { liked: false };
  }

  async bookmark(userId: string, postId: string) {
    await this.assertVisible(userId, postId);
    await this.database.postBookmark.upsert({
      where: { postId_userId: { postId, userId } },
      create: { postId, userId },
      update: {},
    });
    return { bookmarked: true };
  }

  async unbookmark(userId: string, postId: string) {
    await this.assertVisible(userId, postId);
    await this.database.postBookmark.deleteMany({ where: { postId, userId } });
    return { bookmarked: false };
  }
}
