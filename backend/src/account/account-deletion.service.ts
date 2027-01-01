import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { MediaService } from '../media/media.service';

@Injectable()
export class AccountDeletionService {
  constructor(
    private readonly database: DatabaseService,
    private readonly media: MediaService,
  ) {}

  async deleteAccount(userId: string): Promise<{ success: true; financialRecordsRetained: true }> {
    const supabaseUrl = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!supabaseUrl || !serviceKey) {
      throw new ServiceUnavailableException('Account deletion is not configured');
    }

    const assets = await this.database.mediaAsset.findMany({
      where: { ownerId: userId },
      select: { storageKey: true },
    });
    // Do not proceed if private media cannot be deleted from Tigris.
    for (const asset of assets) await this.media.deleteObject(asset.storageKey);

    const response = await fetch(`${supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
      method: 'DELETE',
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
      signal: AbortSignal.timeout(10_000),
    });
    // A retry after Supabase deleted the identity but Neon failed must be safe.
    // Supabase returns 404 when the identity is already absent; treat that as complete.
    if (!response.ok && response.status !== 404) {
      throw new ServiceUnavailableException('The identity provider could not delete the account');
    }

    // Financial ledgers and advertiser campaigns are retained for accounting
    // integrity. The user record is anonymized because those records reference it.
    await this.database.$transaction(async (tx) => {
      const posts = await tx.post.findMany({ where: { authorId: userId }, select: { id: true } });
      const postIds = posts.map((row) => row.id);
      const [comments, messages, stories] = await Promise.all([
        tx.comment.findMany({
          where: { OR: [{ authorId: userId }, ...(postIds.length ? [{ postId: { in: postIds } }] : [])] },
          select: { id: true },
        }),
        tx.message.findMany({ where: { senderId: userId }, select: { id: true } }),
        tx.story.findMany({ where: { authorId: userId }, select: { id: true } }),
      ]);
      const contentIds = [...posts, ...comments, ...messages, ...stories].map((row) => row.id);
      if (contentIds.length) {
        await tx.contentTranslation.deleteMany({ where: { contentId: { in: contentIds } } });
      }

      await tx.message.deleteMany({ where: { senderId: userId } });
      await tx.comment.deleteMany({ where: { authorId: userId } });
      await tx.post.deleteMany({ where: { authorId: userId } });
      await tx.story.deleteMany({ where: { authorId: userId } });
      await tx.conversationMember.deleteMany({ where: { userId } });
      await tx.messageReceipt.deleteMany({ where: { userId } });
      await tx.storyView.deleteMany({ where: { viewerId: userId } });
      await tx.postReaction.deleteMany({ where: { userId } });
      await tx.postBookmark.deleteMany({ where: { userId } });
      await tx.follow.deleteMany({ where: { OR: [{ followerId: userId }, { followingId: userId }] } });
      await tx.userBlock.deleteMany({ where: { OR: [{ blockerId: userId }, { blockedId: userId }] } });
      await tx.callParticipant.deleteMany({ where: { userId } });
      await tx.call.deleteMany({ where: { startedById: userId } });
      await tx.pushToken.deleteMany({ where: { userId } });
      await tx.userSession.deleteMany({ where: { userId } });
      await tx.mediaAsset.deleteMany({ where: { ownerId: userId } });
      await tx.advertiser.updateMany({
        where: { userId },
        data: { companyName: 'Compte supprimé', description: null, website: null, verified: false },
      });
      await tx.user.update({
        where: { id: userId },
        data: {
          email: `deleted+${userId}@deleted.meetly.invalid`,
          displayName: 'Compte supprimé',
          username: null,
          phoneNumber: null,
          avatarUrl: null,
          coverUrl: null,
          bio: '',
          region: null,
          isPublic: false,
          isVerified: false,
          lastSeen: null,
        },
      });
    });

    return { success: true, financialRecordsRetained: true };
  }
}
