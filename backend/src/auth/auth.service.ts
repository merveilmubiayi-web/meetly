import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes } from 'node:crypto';
import * as bcrypt from 'bcryptjs';
import { DatabaseService } from '../database/database.service';

const ACCESS_TOKEN_SECONDS = 900;
const REFRESH_TOKEN_DAYS = 30;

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
      { id: user.id, email: user.email, displayName: user.displayName, createdAt: user.createdAt },
      input.deviceLabel,
    );
  }

  async refresh(refreshToken: string) {
    const oldHash = this.hashToken(refreshToken);
    const session = await this.database.userSession.findUnique({
      where: { refreshTokenHash: oldHash },
      include: { user: { select: { id: true, email: true, displayName: true, createdAt: true } } },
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

  async me(userId: string) {
    const user = await this.database.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, displayName: true, createdAt: true },
    });
    if (!user) throw new UnauthorizedException('Account no longer exists');
    return user;
  }

  private async createSession(
    user: { id: string; email: string; displayName: string; createdAt: Date },
    deviceLabel?: string,
  ) {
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
