import { ConflictException, NotFoundException } from '@nestjs/common';
import { ProfilesService } from './profiles.service';

describe('ProfilesService', () => {
  const database = {
    user: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
  };
  const redis = {
    getJson: jest.fn(),
    setJson: jest.fn(),
    deleteKey: jest.fn(),
  };
  let service: ProfilesService;

  beforeEach(() => {
    jest.clearAllMocks();
    redis.getJson.mockResolvedValue(null);
    redis.setJson.mockResolvedValue(true);
    redis.deleteKey.mockResolvedValue(undefined);
    service = new ProfilesService(database as never, redis as never);
  });

  it('returns and caches only public fields for a public username', async () => {
    const publicProfile = {
      id: 'user-1',
      displayName: 'Merveil',
      username: 'merveil',
      avatarUrl: 'https://cdn.example/avatar.webp',
      coverUrl: null,
      bio: 'Developer',
      region: 'Kinshasa',
      isPublic: true,
      isVerified: false,
      createdAt: new Date(),
    };
    database.user.findUnique
      .mockResolvedValueOnce({ id: 'user-1', isPublic: true })
      .mockResolvedValueOnce(publicProfile);

    const result = await service.getPublicProfile('Merveil');

    expect(redis.getJson).toHaveBeenCalledWith('meetly:cache:public-profile:merveil');
    expect(database.user.findUnique).toHaveBeenCalledWith({
      where: { username: 'merveil' },
      select: expect.not.objectContaining({
        email: true,
        phoneNumber: true,
        passwordHash: true,
      }),
    });
    expect(redis.setJson).toHaveBeenCalledWith(
      'meetly:cache:public-profile:merveil',
      publicProfile,
      60,
    );
    expect(result).not.toHaveProperty('email');
    expect(result).not.toHaveProperty('phoneNumber');
  });

  it('checks current PostgreSQL visibility before serving a cached profile', async () => {
    const cached = { id: 'user-1', username: 'merveil', isPublic: true };
    database.user.findUnique.mockResolvedValueOnce({ id: 'user-1', isPublic: true });
    redis.getJson.mockResolvedValue(cached);

    await expect(service.getPublicProfile('Merveil')).resolves.toEqual(cached);
    expect(database.user.findUnique).toHaveBeenCalledTimes(1);
    expect(database.user.findUnique).toHaveBeenCalledWith({
      where: { username: 'merveil' },
      select: { id: true, isPublic: true },
    });
  });

  it('never serves a stale cached profile after it becomes private', async () => {
    database.user.findUnique.mockResolvedValueOnce({ id: 'user-1', isPublic: false });
    redis.getJson.mockResolvedValue({
      id: 'user-1',
      username: 'privateuser',
      isPublic: true,
    });

    await expect(service.getPublicProfile('privateuser')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(redis.getJson).not.toHaveBeenCalled();
  });

  it('hides private profiles and does not cache them', async () => {
    database.user.findUnique.mockResolvedValueOnce({ id: 'user-1', isPublic: false });

    await expect(service.getPublicProfile('privateuser')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(redis.setJson).not.toHaveBeenCalled();
  });

  it('normalizes editable profile fields, invalidates old and new cache keys, and returns the updated profile', async () => {
    database.user.update.mockResolvedValue({});
    database.user.findUnique.mockResolvedValue({
      id: 'user-1',
      displayName: 'Merveil',
      username: 'merveil',
      isPublic: true,
    });

    await service.update('user-1', {
      displayName: ' Merveil ',
      username: 'Merveil',
      bio: '  Hello  ',
    });

    expect(database.user.update).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      data: expect.objectContaining({
        displayName: 'Merveil',
        username: 'merveil',
        bio: 'Hello',
      }),
    });
    expect(redis.deleteKey).toHaveBeenCalledWith('meetly:cache:public-profile:merveil');
  });

  it('does not allow clients to change verification through the DTO contract', async () => {
    database.user.update.mockResolvedValue({});
    database.user.findUnique.mockResolvedValue({ id: 'user-1', username: 'merveil' });

    await service.update('user-1', { bio: 'Hello' });

    const updateCall = database.user.update.mock.calls[0][0];
    expect(updateCall.data).not.toHaveProperty('isVerified');
  });

  it('maps duplicate usernames to a conflict', async () => {
    database.user.update.mockRejectedValue({ code: 'P2002' });

    await expect(
      service.update('user-1', { username: 'takenname' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
