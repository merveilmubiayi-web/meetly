import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DatabaseService } from '../database/database.service';
import { LedgerService } from '../ledger/ledger.service';

const DAILY_CAP = 5; // annonces servies par personne et par 24 h
const MIN_VIEW_MS = 1_000;
const MAX_AGE_MS = 10 * 60_000;

@Injectable()
export class AdDeliveryService {
  constructor(
    private readonly db: DatabaseService,
    private readonly ledger: LedgerService,
    private readonly config: ConfigService,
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

  async next(viewerId: string) {
    const now = new Date();
    const seen = await this.db.adImpression.count({
      where: { viewerId, servedAt: { gt: new Date(now.getTime() - 86_400_000) } },
    });
    if (seen >= DAILY_CAP) return { ad: null };
    const campaigns = await this.db.adCampaign.findMany({
      where: {
        status: 'APPROVED', rewarded: false, startsAt: { lte: now }, endsAt: { gt: now },
        advertiser: { userId: { not: viewerId } },
      },
      include: { advertiser: { select: { companyName: true } } },
      take: 50,
    });
    // Ordre aléatoire simple pour ne pas toujours servir la même campagne.
    for (const campaign of campaigns.sort(() => Math.random() - 0.5)) {
      if ((await this.ledger.balance(this.account(campaign.id))) < this.price()) continue;
      const impression = await this.db.adImpression.create({ data: { campaignId: campaign.id, viewerId } });
      return {
        ad: {
          impressionId: impression.id, label: 'Sponsorisé', advertiser: campaign.advertiser.companyName,
          headline: campaign.headline, imageUrl: campaign.imageUrl, linkUrl: campaign.linkUrl,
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
    await this.ledger.post({
      idempotencyKey: `impression:${row.id}`,
      type: 'AD_CHARGE', source: 'ad_impression', externalRef: row.id,
      legs: [
        { account: this.account(row.campaignId), amountMicros: -price },
        { account: { kind: 'PLATFORM_REVENUE', ownerKey: 'platform', currency: 'USD' }, amountMicros: price },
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
