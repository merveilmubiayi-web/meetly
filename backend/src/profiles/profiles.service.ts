import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { UpdateProfileDto } from './dto/update-profile.dto';

@Injectable()
export class ProfilesService {
  constructor(private readonly database: DatabaseService) {}

  async getMe(userId: string) {
    const user = await this.database.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        displayName: true,
        username: true,
        phoneNumber: true,
        avatarUrl: true,
        coverUrl: true,
        bio: true,
        region: true,
        isPublic: true,
        isVerified: true,
        language: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    if (!user) throw new NotFoundException('Profile not found');
    return user;
  }

  async getPublicProfile(username: string) {
    const user = await this.database.user.findUnique({
      where: { username: username.toLowerCase() },
      select: {
        id: true,
        displayName: true,
        username: true,
        avatarUrl: true,
        coverUrl: true,
        bio: true,
        region: true,
        isPublic: true,
        isVerified: true,
        createdAt: true,
      },
    });
    if (!user || !user.isPublic) throw new NotFoundException('Profile not found');
    return user;
  }

  async update(userId: string, input: UpdateProfileDto) {
    const data = {
      ...input,
      ...(input.displayName !== undefined
        ? { displayName: input.displayName.trim() }
        : {}),
      ...(input.username !== undefined
        ? { username: input.username.trim().toLowerCase() }
        : {}),
      ...(input.bio !== undefined ? { bio: input.bio.trim() } : {}),
      ...(input.region !== undefined ? { region: input.region.trim() } : {}),
      ...(input.phoneNumber !== undefined
        ? { phoneNumber: input.phoneNumber.trim() }
        : {}),
    };
    try {
      await this.database.user.update({ where: { id: userId }, data });
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Username is already in use');
      }
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'P2025'
      ) {
        throw new NotFoundException('Profile not found');
      }
      throw error;
    }
    return this.getMe(userId);
  }
}
