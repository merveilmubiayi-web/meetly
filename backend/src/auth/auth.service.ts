import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes } from 'node:crypto';
import * as bcrypt from 'bcryptjs';
import { DatabaseService } from '../database/database.service';

const ACCESS_TOKEN_SECONDS = 900;
const REFRESH_TOKEN_DAYS = 30;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type PublicUser = {
  id: string;
  email: string;
  displayName: string;
  createdAt: Date;
};

@Injectable()
export class AuthService {
  constructor(
    private readonly database: DatabaseService,
    private readonly jwt: JwtService,
  ) {}

  async register(input: {
    email: string;
    password: string;
    displayName: string;
    deviceLabel?: string;
  }) {
    if (Buffer.byteLength(input.password, 'utf8') > 72) {
      throw new BadRequestException('Password must not exceed 72 UTF-8 bytes');
    }
    const email = input.email.trim().toLowerCase();
    const passwordHash = await bcrypt.hash(input.password, 12);
    try {
      const user = await this.database.user.create({
        data: { email, passwordHash, displayName: input.displayName.trim() },
        select: { id: true, email: true, displayName: true, createdAt: true },
      });
      return this.createSession(user, input.deviceLabel);
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('An account with this email already exists');
      }
      throw error;
    }
  }

  async syncSupabaseIdentity(input: {
    supabaseAccessToken: string;
    deviceLabel?: string;
  }) {
    const supabaseUrl = process.env.SUPABASE_URL?.replace(/\/$/, '');
    const supabaseAnonKey = process.env.SUPABASE_ANON_KEY;
    if (!supabaseUrl || !supabaseAnonKey) {
      throw new ServiceUnavailableException(
        'Legacy identity verification is not configured',
      );
    }

    let response: Response;
    try {
      response = await fetch(`${supabaseUrl}/auth/v1/user`, {
        headers: {
          apikey: supabaseAnonKey,
          Authorization: `Bearer ${input.supabaseAccessToken}`,
        },
        signal: AbortSignal.timeout(5_000),
      });
    } catch {
      throw new ServiceUnavailableException(
        'Legacy identity provider is temporarily unavailable',
      );
    }
    if (response.status === 401 || response.status === 403) {
      throw new UnauthorizedException('Supabase session is invalid or expired');
    }
    if (!response.ok) {
      throw new ServiceUnavailableException(
        'Legacy identity provider could not verify the session',
      );
    }

    let identity: {
      id?: string;
      email?: string;
      user_metadata?: Record<string, unknown>;
    };
    try {
      identity = (await response.json()) as typeof identity;
    } catch {
      throw new UnauthorizedException('Supabase returned an invalid identity');
    }
    if (
      !identity.id ||
      !UUID_PATTERN.test(identity.id) ||
      !identity.email ||
      identity.email.length > 320
    ) {
      throw new UnauthorizedException('Supabase did not return a valid identity');
    }

    const email = identity.email.trim().toLowerCase();
    const metadata = identity.user_metadata ?? {};
    const displayNameValue =
      metadata.name ?? metadata.full_name ?? email.split('@')[0];
    const displayName =
      typeof displayNameValue === 'string' && displayNameValue.trim()
        ? displayNameValue.trim().slice(0, 80)
        : email.split('@')[0].slice(0, 80);
    const username =
      typeof metadata.username === 'string' && metadata.username.trim()
        ? metadata.username.trim().slice(0, 30)
        : undefined;
    const phoneNumber =
      typeof metadata.phoneNumber === 'string' && metadata.phoneNumber.trim()
        ? metadata.phoneNumber.trim().slice(0, 30)
        : undefined;

    const existingByEmail = await this.database.user.findUnique({
      where: { email },
      select: { id: true },
    });
    if (existingByEmail && existingByEmail.id !== identity.id) {
      throw new ConflictException(
        'This email is already linked to another MEETLY identity',
      );
    }

    // Keep the Supabase UUID so existing relationships and records retain the
    // same owner. On update, never replace the existing password hash.
    const passwordHash = await bcrypt.hash(
      randomBytes(48).toString('base64url'),
      12,
    );
    try {
      const user = await this.database.user.upsert({
        where: { id: identity.id },
        create: {
          id: identity.id,
          email,
          passwordHash,
          displayName,
          ...(username ? { username } : {}),
          ...(phoneNumber ? { phoneNumber } : {}),
        },
        update: {
          email,
          displayName,
          ...(username ? { username } : {}),
          ...(phoneNumber ? { phoneNumber } : {}),
        },
        select: { id: true, email: true, displayName: true, createdAt: true },
      });
      return this.createSession(
        user,
        input.deviceLabel?.slice(0, 120) || 'MEETLY mobile',
      );
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'The verified identity conflicts with an existing MEETLY profile',
        );
      }
      throw error;
    }
  }

  async login(input: { email: string; password: string; deviceLabel?: string }) {
    if (Buffer.byteLength(input.password, 'utf8') > 72) {
      throw new UnauthorizedException('Invalid email or password');
    }
    const user = await this.database.user.findUnique({
      where: { email: input.email.trim().toLowerCase() },
    });
    const valid = user
      ? await bcrypt.compare(input.password, user.passwordHash)
      : false;
    if (!user || !valid) {
      throw new UnauthorizedException('Invalid email or password');
    }
    return this.createSession(
      {
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        createdAt: user.createdAt,
      },
      input.deviceLabel,
    );
  }

  async refresh(refreshToken: string) {
    const oldHash = this.hashToken(refreshToken);
    const session = await this.database.userSession.findUnique({
      where: { refreshTokenHash: oldHash },
      include: {
        user: {
          select: { id: true, email: true, displayName: true, createdAt: true },
        },
      },
    });
    const now = new Date();
    if (!session || session.revokedAt || session.expiresAt <= now) {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    const nextRefreshToken = randomBytes(48).toString('base64url');
    const nextExpiresAt = this.refreshExpiry();
    const rotated = await this.database.userSession.updateMany({
      where: {
        id: session.id,
        refreshTokenHash: oldHash,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      data: {
        refreshTokenHash: this.hashToken(nextRefreshToken),
        expiresAt: nextExpiresAt,
      },
    });
    if (rotated.count !== 1) {
      throw new UnauthorizedException('Refresh token has already been used');
    }

    return {
      user: session.user,
      accessToken: await this.signAccessToken(session.user.id, session.id),
      refreshToken: nextRefreshToken,
      tokenType: 'Bearer',
      expiresIn: ACCESS_TOKEN_SECONDS,
    };
  }

  async logout(userId: string, sessionId: string): Promise<{ success: true }> {
    await this.database.userSession.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return { success: true };
  }

  async listSessions(userId: string, currentSessionId: string) {
    const sessions = await this.database.userSession.findMany({
      where: {
        userId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        deviceLabel: true,
        createdAt: true,
        expiresAt: true,
      },
    });
    return sessions.map((session) => ({
      ...session,
      isCurrent: session.id === currentSessionId,
    }));
  }

  async revokeSession(
    userId: string,
    sessionId: string,
  ): Promise<{ success: true }> {
    const result = await this.database.userSession.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (result.count !== 1) {
      throw new NotFoundException('Session not found or already revoked');
    }
    return { success: true };
  }

  async me(userId: string) {
    const user = await this.database.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, displayName: true, createdAt: true },
    });
    if (!user) throw new UnauthorizedException('Account no longer exists');
    return user;
  }

  private async createSession(user: PublicUser, deviceLabel?: string) {
    const refreshToken = randomBytes(48).toString('base64url');
    const session = await this.database.userSession.create({
      data: {
        userId: user.id,
        refreshTokenHash: this.hashToken(refreshToken),
        expiresAt: this.refreshExpiry(),
        deviceLabel: deviceLabel?.slice(0, 120),
      },
    });
    return {
      user,
      accessToken: await this.signAccessToken(user.id, session.id),
      refreshToken,
      tokenType: 'Bearer',
      expiresIn: ACCESS_TOKEN_SECONDS,
    };
  }

  private async signAccessToken(userId: string, sessionId: string) {
    return this.jwt.signAsync(
      { typ: 'access', sid: sessionId },
      { subject: userId, expiresIn: ACCESS_TOKEN_SECONDS },
    );
  }

  private refreshExpiry(): Date {
    return new Date(Date.now() + REFRESH_TOKEN_DAYS * 24 * 60 * 60 * 1000);
  }

  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}
