import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { readableAsset } from '../ads/ad-asset';
import { FraudService } from '../fraud/fraud.service';
import { MediaService } from '../media/media.service';
import { DatabaseService } from '../database/database.service';
import { LedgerService } from '../ledger/ledger.service';

const DAILY_CAP = 5;
const GRACE_MS = 5 * 60_000;

/** La récompense reste « en attente » : aucun retrait n'est possible à ce stade. */
@Injectable()
export class RewardsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly ledger: LedgerService,
    private readonly config: ConfigService,
    private readonly media?: MediaService,
    private readonly fraud?: FraudService,
  ) {}

  /** Fermé par défaut. Seuls des testeurs adultes désignés y ont accès. */
  private allowed(userId: string): boolean {
    const ids = (this.config.get<string>('REWARDS_ALLOWED_USER_IDS') ?? '').split(',').map((v) => v.trim());
    return this.config.get<string>('REWARDS_ENABLED') === 'true' && ids.includes(userId);
  }

  private amounts() {
    const read = (name: string, fallback: string) => {
      const value = this.config.get<string>(name) ?? fallback;
      if (!/^[1-9]\d{0,9}$/.test(value)) throw new Error(`${name} invalide`);
      return BigInt(value);
    };
    // Valeurs de test : 0,06 USD facturés, 0,02 USD pour l'utilisateur.
    const price = read('REWARD_PRICE_MICROS', '60000');
    const reward = read('REWARD_USER_MICROS', '20000');
    if (reward >= price) throw new Error('La récompense doit rester inférieure au prix');
    return { price, reward };
  }

  private budget(campaignId: string) {
    return { kind: 'ADVERTISER_BUDGET' as const, ownerKey: `campaign:${campaignId}`, currency: 'USD' };
  }

  async overview(userId: string) {
    const account = (kind: 'USER_PENDING' | 'USER_AVAILABLE') => ({ kind, ownerKey: userId, currency: 'USD' });
    const [pending, available, history] = await Promise.all([
      this.ledger.balance(account('USER_PENDING')),
      this.ledger.balance(account('USER_AVAILABLE')),
      this.db.rewardSession.findMany({
        where: { userId, completedAt: { not: null } }, orderBy: { completedAt: 'desc' }, take: 50,
        select: { id: true, rewardMicros: true, completedAt: true },
      }),
    ]);
    return {
      enabled: this.allowed(userId),
      pendingMicros: pending.toString(),
      availableMicros: available.toString(),
      history: history.map((h) => ({ ...h, rewardMicros: h.rewardMicros.toString() })),
    };
  }

  async offers(userId: string) {
    if (!this.allowed(userId)) return [];
    const now = new Date();
    const { price, reward } = this.amounts();
    const campaigns = await this.db.adCampaign.findMany({
      where: {
        status: 'APPROVED', rewarded: true, startsAt: { lte: now }, endsAt: { gt: now },
        advertiser: { userId: { not: userId } },
        rewardSessions: { none: { userId, completedAt: { not: null } } },
      },
      include: { advertiser: { select: { companyName: true } } },
      take: 20,
    });
    const funded = [];
    for (const c of campaigns) {
      if ((await this.ledger.balance(this.budget(c.id))) < price) continue;
      funded.push({
        campaignId: c.id, advertiser: c.advertiser.companyName, headline: c.headline,
        durationSeconds: c.durationSeconds, rewardMicros: reward.toString(),
      });
    }
    return funded;
  }

  async start(userId: string, campaignId: string) {
    if (!this.allowed(userId)) throw new ForbiddenException('Récompenses indisponibles');
    await this.fraud?.assertAllowed(userId);
    const offer = (await this.offers(userId)).find((o) => o.campaignId === campaignId);
    if (!offer) throw new NotFoundException('Publicité indisponible');
    const campaign = await this.db.adCampaign.findUniqueOrThrow({ where: { id: campaignId }, include: { advertiser: { select: { userId: true } } } });
    const { price, reward } = this.amounts();
    const session = await this.db.$transaction(async (tx) => {
      // Une demande à la fois par personne, pour que le plafond tienne.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${userId}, 1))`;
      const today = await tx.rewardSession.count({
        where: { userId, startedAt: { gt: new Date(Date.now() - 86_400_000) }, campaignId: { not: campaignId } },
      });
      if (today >= DAILY_CAP) throw new ConflictException('Plafond quotidien atteint');
      const data = { startedAt: new Date(), rewardMicros: reward, priceMicros: price };
      return tx.rewardSession.upsert({
        where: { campaignId_userId: { campaignId, userId } },
        create: { campaignId, userId, ...data },
        update: data, // une lecture abandonnée repart de zéro
      });
    });
    return { sessionId: session.id, videoUrl: readableAsset(campaign.videoUrl, campaign.advertiser.userId, this.media), durationSeconds: campaign.durationSeconds };
  }

  async complete(userId: string, sessionId: string) {
    if (!this.allowed(userId)) throw new ForbiddenException('Récompenses indisponibles');
    const session = await this.db.rewardSession.findFirst({
      where: { id: sessionId, userId }, include: { campaign: true },
    });
    if (!session) throw new NotFoundException('Session introuvable');
    const done = { rewardMicros: session.rewardMicros.toString(), status: 'PENDING' };
    if (session.completedAt) return done;
    const age = Date.now() - session.startedAt.getTime();
    const duration = (session.campaign.durationSeconds ?? 60) * 1000;
    if (age < duration) await this.fraud?.report(userId, 'early_completion');
    if (age < duration || age > duration + GRACE_MS) throw new BadRequestException('Visionnage non recevable');
    await this.ledger.post({
      idempotencyKey: `reward:${session.id}`,
      type: 'REWARD_CREDIT', source: 'rewarded_ad', externalRef: session.id,
      legs: [
        { account: this.budget(session.campaignId), amountMicros: -session.priceMicros },
        { account: { kind: 'USER_PENDING', ownerKey: userId, currency: 'USD' }, amountMicros: session.rewardMicros },
        { account: { kind: 'PLATFORM_REVENUE', ownerKey: 'platform', currency: 'USD' }, amountMicros: session.priceMicros - session.rewardMicros },
      ],
    });
    await this.db.rewardSession.updateMany({ where: { id: session.id, completedAt: null }, data: { completedAt: new Date() } });
    return done;
  }
}
