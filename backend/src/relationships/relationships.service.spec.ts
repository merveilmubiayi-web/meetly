import { BadRequestException, NotFoundException } from '@nestjs/common';
import { RelationshipsService } from './relationships.service';

describe('RelationshipsService', () => {
  const database = {
    user: { findUnique: jest.fn() },
    userBlock: { findFirst: jest.fn(), upsert: jest.fn(), deleteMany: jest.fn() },
    follow: { upsert: jest.fn(), deleteMany: jest.fn(), findMany: jest.fn() },
    $transaction: jest.fn(),
  };
  let service: RelationshipsService;
  beforeEach(() => {
    jest.clearAllMocks();
    database.userBlock.findFirst.mockResolvedValue(null);
    service = new RelationshipsService(database as never);
  });

  it('creates accepted follows for public profiles', async () => {
    database.user.findUnique.mockResolvedValue({ id: 'target', isPublic: true });
    database.follow.upsert.mockResolvedValue({ status: 'ACCEPTED' });
    await service.follow('actor', 'target');
    expect(database.follow.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ followerId: 'actor', followingId: 'target', status: 'ACCEPTED' }),
    }));
  });

  it('creates pending follow requests for private profiles', async () => {
    database.user.findUnique.mockResolvedValue({ id: 'target', isPublic: false });
    database.follow.upsert.mockResolvedValue({ status: 'PENDING' });
    await service.follow('actor', 'target');
    expect(database.follow.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ status: 'PENDING' }),
    }));
  });

  it('rejects self-follow', async () => {
    await expect(service.follow('same', 'same')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('hides users when either side has blocked the other', async () => {
    database.user.findUnique.mockResolvedValue({ id: 'target', isPublic: true });
    database.userBlock.findFirst.mockResolvedValue({ blockerId: 'target' });
    await expect(service.follow('actor', 'target')).rejects.toBeInstanceOf(NotFoundException);
    expect(database.follow.upsert).not.toHaveBeenCalled();
  });

  it('rejects invalid pagination limits', async () => {
    await expect(service.list('actor', 'followers', undefined, '500')).rejects.toBeInstanceOf(BadRequestException);
  });
});
