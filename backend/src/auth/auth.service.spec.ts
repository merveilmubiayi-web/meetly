import {
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AuthService } from './auth.service';

describe('AuthService', () => {
  let service: AuthService;
  const database = {
    user: {
      create: jest.fn(),
      findUnique: jest.fn(),
      upsert: jest.fn(),
    },
    userSession: {
      create: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      updateMany: jest.fn(),
    },
  };
  const jwt = { signAsync: jest.fn() };

  beforeEach(() => {
    jest.resetAllMocks();
    jwt.signAsync.mockResolvedValue('access.jwt.token');
    process.env.SUPABASE_URL = 'https://example.supabase.co';
    process.env.SUPABASE_ANON_KEY = 'test-publishable-key';
    service = new AuthService(database as never, jwt as unknown as JwtService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_ANON_KEY;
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

  it('creates a Neon identity using the verified Supabase UUID without replacing passwords on update', async () => {
    const identityId = '6d1a0d82-0e9b-4a37-8b8a-2f5e5a72a110';
    const user = {
      id: identityId,
      email: 'person@example.com',
      displayName: 'Person',
      createdAt: new Date(),
    };
    database.user.findUnique.mockResolvedValue(null);
    database.user.upsert.mockResolvedValue(user);
    database.userSession.create.mockImplementation(async ({ data }) => ({
      id: 'session-bridge',
      ...data,
    }));
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        id: identityId,
        email: ' Person@Example.com ',
        user_metadata: { name: 'Person', username: '@person', phoneNumber: '+243000000000' },
      }),
    } as Response);

    const result = await service.syncSupabaseIdentity({
      supabaseAccessToken: 's'.repeat(120),
      deviceLabel: 'iPhone',
    });

    expect(fetchSpy).toHaveBeenCalledWith(
      'https://example.supabase.co/auth/v1/user',
      expect.objectContaining({
        headers: {
          apikey: 'test-publishable-key',
          Authorization: `Bearer ${'s'.repeat(120)}`,
        },
      }),
    );
    const upsert = database.user.upsert.mock.calls[0][0];
    expect(upsert.where).toEqual({ id: identityId });
    expect(upsert.create).toEqual(
      expect.objectContaining({
        id: identityId,
        email: 'person@example.com',
        displayName: 'Person',
        username: '@person',
        phoneNumber: '+243000000000',
        passwordHash: expect.any(String),
      }),
    );
    expect(upsert.update).not.toHaveProperty('passwordHash');
    expect(result.user.id).toBe(identityId);
    expect(result.user).not.toHaveProperty('passwordHash');
    expect(result.accessToken).toBe('access.jwt.token');
  });

  it('refuses to attach a Supabase identity to another account email', async () => {
    const identityId = '6d1a0d82-0e9b-4a37-8b8a-2f5e5a72a110';
    database.user.findUnique.mockResolvedValue({ id: 'different-user-id' });
    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ id: identityId, email: 'person@example.com' }),
    } as Response);

    await expect(
      service.syncSupabaseIdentity({ supabaseAccessToken: 's'.repeat(120) }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(database.user.upsert).not.toHaveBeenCalled();
  });

  it('rejects an invalid Supabase access token', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({}),
    } as Response);
    await expect(
      service.syncSupabaseIdentity({ supabaseAccessToken: 's'.repeat(120) }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('fails closed when the legacy identity provider is not configured', async () => {
    delete process.env.SUPABASE_URL;
    await expect(
      service.syncSupabaseIdentity({ supabaseAccessToken: 's'.repeat(120) }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('lists only active sessions owned by the authenticated user and marks the current one', async () => {
    database.userSession.findMany.mockResolvedValue([
      { id: 'session-1', deviceLabel: 'iPhone', createdAt: new Date(), expiresAt: new Date() },
      { id: 'session-2', deviceLabel: 'Web', createdAt: new Date(), expiresAt: new Date() },
    ]);
    const sessions = await service.listSessions('user-1', 'session-1');
    expect(database.userSession.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ userId: 'user-1', revokedAt: null }),
      }),
    );
    expect(sessions.map((session) => session.isCurrent)).toEqual([true, false]);
  });

  it('revokes only a session owned by the authenticated user', async () => {
    database.userSession.updateMany.mockResolvedValue({ count: 1 });
    await expect(service.revokeSession('user-1', 'session-2')).resolves.toEqual({
      success: true,
    });
    expect(database.userSession.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'session-2', userId: 'user-1', revokedAt: null },
      }),
    );
  });

  it('does not disclose or revoke a session owned by another account', async () => {
    database.userSession.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      service.revokeSession('user-1', 'another-users-session'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
