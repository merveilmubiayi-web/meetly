import { createHmac, timingSafeEqual } from 'node:crypto';
import { getTrustedClientIp } from './client-ip-tracker';

/** Identifiant de l'utilisateur seulement si le jeton d'accès est authentique et non expiré. */
export function verifiedSubject(authorization: unknown, secret: string | undefined): string | null {
  if (typeof authorization !== 'string' || !authorization.startsWith('Bearer ') || !secret) return null;
  const parts = authorization.slice(7).split('.');
  if (parts.length !== 3) return null;
  const expected = createHmac('sha256', secret).update(`${parts[0]}.${parts[1]}`).digest();
  const given = Buffer.from(parts[2], 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
      sub?: unknown; exp?: unknown; typ?: unknown;
    };
    if (claims.typ !== 'access' || typeof claims.sub !== 'string') return null;
    if (typeof claims.exp === 'number' && claims.exp * 1000 <= Date.now()) return null;
    return claims.sub;
  } catch {
    return null;
  }
}

/** Par utilisateur quand c'est possible : beaucoup d'abonnés mobiles partagent la même IP. */
export function rateLimitTracker(request: Record<string, unknown>): string {
  const headers = request.headers as Record<string, unknown> | undefined;
  const userId = verifiedSubject(headers?.authorization, process.env.JWT_SECRET);
  return userId ? `user:${userId}` : getTrustedClientIp(request);
}
