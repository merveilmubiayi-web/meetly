import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MediaService } from '../media/media.service';
import { readableAsset } from './ad-asset';
import { DatabaseService } from '../database/database.service';
import { AD_CREATOR_BPS, splitShare } from '../ledger/ledger.rules';
import { LedgerService } from '../ledger/ledger.service';

const DAILY_CAP = 5; // annonces servies par personne et par 24 h
const MIN_VIEW_MS = 1_000;
const MAX_AGE_MS = 10 * 60_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class AdDeliveryService {
  constructor(
    private readonly db: DatabaseService,
    private readonly ledger: LedgerService,
    private readonly config: ConfigService,
    private readonly media?: MediaService,
  ) {}

  /** AD_CPM_MICROS : prix pour 1 000 impressions (1 500 000 = 1,50 USD, valeur de test). */
  private price(): bigint {
    const cpm = this.config.get<string>('AD_CPM_MICROS') ?? '1500000';
    if (!/^[1-9]\d{3,11}$/.test(cpm)) throw new Error('AD_CPM_MICROS invalide');
    return BigInt(cpm) / 1000n;
  }

  private account(campaignId: string) {
    return { kind: 'ADVERTISER_BUDGET' as const, ownerKey: `campaign:${campaignId}`, currency: 'USD' };
  }

  private eligible(userId: string): boolean {
    return (this.config.get<string>('CREATOR_ELIGIBLE_USER_IDS') ?? '').split(',').map((v) => v.trim()).includes(userId);
  }

  /** L'auteur est lu côté serveur : l'application ne choisit jamais qui est payé. */
  private async creatorOf(postId: string | undefined, viewerId: string): Promise<string | null> {
    const url = this.config.get<string>('SUPABASE_URL');
    const key = this.config.get<string>('SUPABASE_SERVICE_ROLE_KEY');
    if (!postId || !UUID.test(postId) || !url || !key) return null;
    try {
      const response = await fetch(`${url}/rest/v1/posts?select=author_id&id=eq.${postId}`, {
        headers: { apikey: key, Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) return null;
      const [post] = (await response.json()) as { author_id: string }[];
      if (!post || post.author_id === viewerId || !this.eligible(post.author_id)) return null;
      const user = await this.db.user.findUnique({ where: { id: post.author_id }, select: { id: true } });
      return user?.id ?? null;
    } catch {
      return null; // l'annonce s'affiche, sans part créateur
    }
  }

  /** Solde et gains publicitaires d'un créateur. */
  async earnings(creatorId: string, now = new Date()) {
    const account = (kind: 'USER_PENDING' | 'USER_AVAILABLE') => ({ kind, ownerKey: creatorId, currency: 'USD' });
    const paid = { creatorId, viewedAt: { not: null } };
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const [pending, available, total, month] = await Promise.all([
      this.ledger.balance(account('USER_PENDING')),
      this.ledger.balance(account('USER_AVAILABLE')),
      this.db.adImpression.aggregate({ where: paid, _sum: { creatorMicros: true }, _count: true }),
      this.db.adImpression.aggregate({ where: { creatorId, viewedAt: { gte: monthStart } }, _sum: { creatorMicros: true }, _count: true }),
    ]);
    return {
      eligible: this.eligible(creatorId),
      sharePercent: AD_CREATOR_BPS / 100,
      pendingMicros: pending.toString(),
      availableMicros: available.toString(),
      totalMicros: (total._sum.creatorMicros ?? 0n).toString(),
      totalViews: total._count,
      monthMicros: (month._sum.creatorMicros ?? 0n).toString(),
      monthViews: month._count,
    };
  }

  async next(viewerId: string, postId?: string) {
    const now = new Date();
    // Premium : pas de publicité dans le fil.
    const premium = await this.db.purchase.count({ where: { userId: viewerId, kind: 'PREMIUM', expiresAt: { gt: now } } });
    if (premium) return { ad: null };
    const seen = await this.db.adImpression.count({
      where: { viewerId, servedAt: { gt: new Date(now.getTime() - 86_400_000) } },
    });
    if (seen >= DAILY_CAP) return { ad: null };
    const campaigns = await this.db.adCampaign.findMany({
      where: {
        status: 'APPROVED', rewarded: false, startsAt: { lte: now }, endsAt: { gt: now },
        advertiser: { userId: { not: viewerId } },
      },
      include: { advertiser: { select: { companyName: true, userId: true } } },
      take: 50,
    });
    // Ordre aléatoire simple pour ne pas toujours servir la même campagne.
    for (const campaign of campaigns.sort(() => Math.random() - 0.5)) {
      if ((await this.ledger.balance(this.account(campaign.id))) < this.price()) continue;
      const creatorId = await this.creatorOf(postId, viewerId);
      // Part calculée sur le montant réellement facturé, figée au moment où l'annonce est servie.
      const creatorMicros = creatorId ? splitShare(this.price(), AD_CREATOR_BPS).creator : 0n;
      const impression = await this.db.adImpression.create({ data: { campaignId: campaign.id, viewerId, creatorId, creatorMicros } });
      return {
        ad: {
          impressionId: impression.id, label: 'Sponsorisé', advertiser: campaign.advertiser.companyName,
          headline: campaign.headline, linkUrl: campaign.linkUrl,
          imageUrl: readableAsset(campaign.imageUrl, campaign.advertiser.userId, this.media),
          videoUrl: readableAsset(campaign.videoUrl, campaign.advertiser.userId, this.media),
        },
      };
    }
    return { ad: null };
  }

  /** Facturée une seule fois, et seulement après un délai minimal d’affichage. */
  async impression(viewerId: string, impressionId: string) {
    const row = await this.own(viewerId, impressionId);
    if (row.viewedAt) return { counted: true };
    const age = Date.now() - row.servedAt.getTime();
    if (age < MIN_VIEW_MS || age > MAX_AGE_MS) throw new BadRequestException('Impression non recevable');
    const price = this.price();
    const share = row.creatorId && row.creatorMicros < price ? row.creatorMicros : 0n;
    await this.ledger.post({
      idempotencyKey: `impression:${row.id}`,
      type: 'AD_CHARGE', source: 'ad_impression', externalRef: row.id,
      legs: [
        { account: this.account(row.campaignId), amountMicros: -price },
        { account: { kind: 'PLATFORM_REVENUE', ownerKey: 'platform', currency: 'USD' }, amountMicros: price - share },
        ...(share > 0n ? [{ account: { kind: 'USER_PENDING' as const, ownerKey: row.creatorId!, currency: 'USD' }, amountMicros: share }] : []),
      ],
    });
    await this.db.adImpression.updateMany({ where: { id: row.id, viewedAt: null }, data: { viewedAt: new Date() } });
    return { counted: true };
  }

  async click(viewerId: string, impressionId: string) {
    const row = await this.own(viewerId, impressionId);
    if (!row.viewedAt) throw new BadRequestException('Annonce non affichée');
    await this.db.adImpression.updateMany({ where: { id: row.id, clickedAt: null }, data: { clickedAt: new Date() } });
    return { counted: true };
  }

  private async own(viewerId: string, id: string) {
    const row = await this.db.adImpression.findFirst({ where: { id, viewerId } });
    if (!row) throw new NotFoundException('Impression introuvable');
    return row;
  }
}
