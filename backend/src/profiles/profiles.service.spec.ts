import { ConflictException, NotFoundException } from '@nestjs/common';
import { ProfilesService } from './profiles.service';

describe('ProfilesService', () => {
  const database = {
    user: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
  };
  let service: ProfilesService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new ProfilesService(database as never);
  });

  it('returns only public fields for a public username', async () => {
    database.user.findUnique.mockResolvedValue({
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
    });

    const result = await service.getPublicProfile('Merveil');

    expect(database.user.findUnique).toHaveBeenCalledWith({
      where: { username: 'merveil' },
      select: expect.not.objectContaining({
        email: true,
        phoneNumber: true,
        passwordHash: true,
      }),
    });
    expect(result).not.toHaveProperty('email');
    expect(result).not.toHaveProperty('phoneNumber');
  });

  it('hides private profiles from public lookup', async () => {
    database.user.findUnique.mockResolvedValue({
      id: 'user-1',
      username: 'privateuser',
      isPublic: false,
    });

    await expect(service.getPublicProfile('privateuser')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('normalizes editable profile fields and returns the updated profile', async () => {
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
  });

  it('does not allow clients to change verification through the DTO contract', async () => {
    database.user.update.mockResolvedValue({});
    database.user.findUnique.mockResolvedValue({ id: 'user-1' });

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
