import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { MediaService } from '../media/media.service';

@Injectable()
export class AccountDeletionService {
  constructor(
    private readonly database: DatabaseService,
    private readonly media: MediaService,
  ) {}

  async deleteAccount(userId: string): Promise<{ success: true }> {
    const supabaseUrl = process.env.SUPABASE_URL?.replace(/\\/$/, '');
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!supabaseUrl || !serviceKey) {
      throw new ServiceUnavailableException('Account deletion is not configured');
    }

    const assets = await this.database.mediaAsset.findMany({
      where: { ownerId: userId },
      select: { storageKey: true },
    });
    // Keep the account intact if any owned object cannot be removed.
    for (const asset of assets) await this.media.deleteObject(asset.storageKey);

    const response = await fetch(`${supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
      method: 'DELETE',
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      throw new ServiceUnavailableException('The identity provider could not delete the account');
    }

    // Prisma relations on User are configured with cascading deletes.
    await this.database.user.delete({ where: { id: userId } });
    return { success: true };
  }
}
