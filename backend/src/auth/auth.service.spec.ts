import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AuthService } from './auth.service';

describe('AuthService', () => {
  let service: AuthService;
  const database = {
    user: {
      create: jest.fn(),
      findUnique: jest.fn(),
    },
    userSession: {
      create: jest.fn(),
      findUnique: jest.fn(),
      updateMany: jest.fn(),
    },
  };
  const jwt = { signAsync: jest.fn().mockResolvedValue('access.jwt.token') };

  beforeEach(() => {
    jest.clearAllMocks();
    service = new AuthService(
      database as never,
      jwt as unknown as JwtService,
    );
  });

  it('creates a user and stores only a hash of the refresh token', async () => {
    const user = {
      id: 'user-1',
      email: 'person@example.com',
      displayName: 'Person',
      createdAt: new Date(),
    };
    database.user.create.mockResolvedValue(user);
    database.userSession.create.mockImplementation(async ({ data }) => ({
      id: 'session-1',
      ...data,
    }));

    const result = await service.register({
      email: ' Person@Example.com ',
      password: 'a-long-password-123',
      displayName: ' Person ',
    });

    expect(database.user.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        email: 'person@example.com',
        displayName: 'Person',
        passwordHash: expect.any(String),
      }),
      select: expect.any(Object),
    });
    expect(database.userSession.create.mock.calls[0][0].data.refreshTokenHash).not.toBe(
      result.refreshToken,
    );
    expect(result.accessToken).toBe('access.jwt.token');
  });

  it('rejects passwords exceeding bcrypt UTF-8 byte limit', async () => {
    await expect(
      service.register({
        email: 'person@example.com',
        password: 'é'.repeat(37),
        displayName: 'Person',
      }),
    ).rejects.toThrow('72 UTF-8 bytes');
    expect(database.user.create).not.toHaveBeenCalled();
  });

  it('rejects duplicate email registration', async () => {
    database.user.create.mockRejectedValue({ code: 'P2002' });
    await expect(
      service.register({
        email: 'person@example.com',
        password: 'a-long-password-123',
        displayName: 'Person',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects invalid login credentials without disclosing which field failed', async () => {
    database.user.findUnique.mockResolvedValue(null);
    await expect(
      service.login({ email: 'missing@example.com', password: 'wrong' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rotates a refresh token only once', async () => {
    const user = {
      id: 'user-1',
      email: 'person@example.com',
      displayName: 'Person',
      createdAt: new Date(),
    };
    const oldToken = 'r'.repeat(64);
    const hash = await import('node:crypto').then(({ createHash }) =>
      createHash('sha256').update(oldToken).digest('hex'),
    );
    database.userSession.findUnique.mockResolvedValue({
      id: 'session-1',
      refreshTokenHash: hash,
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: null,
      user,
    });
    database.userSession.updateMany.mockResolvedValue({ count: 1 });

    const result = await service.refresh(oldToken);
    expect(database.userSession.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: 'session-1', refreshTokenHash: hash }),
      }),
    );
    expect(result.refreshToken).not.toBe(oldToken);
  });

  it('rejects a refresh token that has already been rotated', async () => {
    database.userSession.findUnique.mockResolvedValue(null);
    await expect(service.refresh('r'.repeat(64))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });
});
