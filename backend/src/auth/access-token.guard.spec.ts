import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AccessTokenGuard, AuthenticatedRequest } from './access-token.guard';

describe('AccessTokenGuard', () => {
  const jwt = { verifyAsync: jest.fn() };
  const database = { userSession: { findFirst: jest.fn() } };
  const request = { headers: {} } as AuthenticatedRequest;
  const context = { switchToHttp: () => ({ getRequest: () => request }) };
  let guard: AccessTokenGuard;

  beforeEach(() => {
    jest.clearAllMocks();
    request.headers = {};
    delete request.authUser;
    guard = new AccessTokenGuard(jwt as unknown as JwtService, database as never);
  });

  it('rejects requests without a Bearer token before querying the session', async () => {
    await expect(guard.canActivate(context as never)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(jwt.verifyAsync).not.toHaveBeenCalled();
    expect(database.userSession.findFirst).not.toHaveBeenCalled();
  });

  it('rejects malformed or expired JWTs', async () => {
    request.headers.authorization = 'Bearer expired-token';
    jwt.verifyAsync.mockRejectedValue(new Error('jwt expired'));
    await expect(guard.canActivate(context as never)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(database.userSession.findFirst).not.toHaveBeenCalled();
  });

  it('rejects tokens that are not access tokens', async () => {
    request.headers.authorization = 'Bearer refresh-token';
    jwt.verifyAsync.mockResolvedValue({ sub: 'user-1', sid: 'session-1', typ: 'refresh' });
    await expect(guard.canActivate(context as never)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(database.userSession.findFirst).not.toHaveBeenCalled();
  });

  it('rejects a valid JWT when its server-side session is revoked or expired', async () => {
    request.headers.authorization = 'Bearer access-token';
    jwt.verifyAsync.mockResolvedValue({ sub: 'user-1', sid: 'session-1', typ: 'access' });
    database.userSession.findFirst.mockResolvedValue(null);
    await expect(guard.canActivate(context as never)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(database.userSession.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'session-1', userId: 'user-1', revokedAt: null, expiresAt: expect.objectContaining({ gt: expect.any(Date) }) }),
    }));
  });

  it('accepts a valid access token only when the matching session is active', async () => {
    request.headers.authorization = 'Bearer access-token';
    jwt.verifyAsync.mockResolvedValue({ sub: 'user-1', sid: 'session-1', typ: 'access' });
    database.userSession.findFirst.mockResolvedValue({ id: 'session-1' });
    await expect(guard.canActivate(context as never)).resolves.toBe(true);
    expect(request.authUser).toEqual({ userId: 'user-1', sessionId: 'session-1' });
  });
});
