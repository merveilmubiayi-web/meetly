import { BadRequestException, NotFoundException } from '@nestjs/common';
import { StoriesService } from './stories.service';

describe('StoriesService', () => {
  const database = {
    story: {
      create: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      deleteMany: jest.fn(),
    },
    storyView: { upsert: jest.fn() },
  };
  let service: StoriesService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new StoriesService(database as never);
  });

  it('creates a story that expires after 24 hours', async () => {
    database.story.create.mockImplementation(async ({ data }) => ({
      id: 'story-1',
      createdAt: data.createdAt,
      expiresAt: data.expiresAt,
      author: { id: data.authorId },
    }));
    const result = await service.create('trusted-user', {
      mediaUrl: 'https://cdn.example/story.jpg',
      mediaType: 'image',
    });
    expect(database.story.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ authorId: 'trusted-user' }),
    }));
    expect(result.expiresAt.getTime() - result.createdAt.getTime()).toBe(86400000);
  });

  it('does not record views for the owner', async () => {
    database.story.findFirst.mockResolvedValue({ id: 'story-1', authorId: 'owner-1' });
    await expect(service.view('owner-1', 'story-1')).resolves.toEqual({
      viewed: false,
      ownStory: true,
    });
    expect(database.storyView.upsert).not.toHaveBeenCalled();
  });

  it('hides expired, private or blocked stories', async () => {
    database.story.findFirst.mockResolvedValue(null);
    await expect(service.view('viewer-1', 'story-1')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejects invalid pagination limits', async () => {
    await expect(service.feed('viewer-1', undefined, '0')).rejects.toBeInstanceOf(BadRequestException);
  });
});
