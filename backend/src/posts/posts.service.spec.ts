import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PostsService } from './posts.service';

describe('PostsService', () => {
  const database = {
    post: {
      create: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      findUnique: jest.fn(),
      updateMany: jest.fn(),
    },
    comment: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      updateMany: jest.fn(),
    },
    postReaction: { upsert: jest.fn(), deleteMany: jest.fn() },
    postBookmark: { upsert: jest.fn(), deleteMany: jest.fn() },
  };
  let service: PostsService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new PostsService(database as never);
  });

  it('rejects empty posts', async () => {
    await expect(service.create('author-1', {})).rejects.toBeInstanceOf(BadRequestException);
    expect(database.post.create).not.toHaveBeenCalled();
  });

  it('creates posts with the authenticated author and normalized text', async () => {
    database.post.create.mockResolvedValue({ id: 'post-1' });
    await service.create('trusted-user-id', { text: '  Hello  ', hashtags: ['Meetly', 'KINSHASA', 'meetly'] });
    expect(database.post.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        authorId: 'trusted-user-id',
        text: 'Hello',
        hashtags: { create: [
          { hashtag: { connectOrCreate: { where: { name: 'meetly' }, create: { name: 'meetly' } } } },
          { hashtag: { connectOrCreate: { where: { name: 'kinshasa' }, create: { name: 'kinshasa' } } } },
        ] },
      }),
    }));
  });

  it('rejects inaccessible or blocked posts before interaction', async () => {
    database.post.findFirst.mockResolvedValue(null);
    await expect(service.like('viewer-1', 'post-1')).rejects.toBeInstanceOf(NotFoundException);
    expect(database.postReaction.upsert).not.toHaveBeenCalled();
  });

  it('rejects invalid pagination limits', async () => {
    await expect(service.feed('viewer-1', undefined, '500')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('returns no private account fields in the feed selection', async () => {
    database.post.findMany.mockResolvedValue([]);
    await service.feed('viewer-1');
    const args = database.post.findMany.mock.calls[0][0];
    expect(args.select.author.select).toEqual({
      id: true,
      displayName: true,
      username: true,
      avatarUrl: true,
      isVerified: true,
    });
  });
});
