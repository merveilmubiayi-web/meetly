import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DatabaseService } from '../database/database.service';

@Injectable()
export class InsightsService {
  constructor(private readonly db: DatabaseService, private readonly config: ConfigService) {}

  /** Dépenses lues dans le registre : ce qui a réellement quitté chaque budget. */
  private async spent(ownerKey: string): Promise<bigint> {
    const sum = await this.db.ledgerEntry.aggregate({
      where: { account: { kind: 'ADVERTISER_BUDGET', ownerKey }, amountMicros: { lt: 0n }, transaction: { type: { in: ['AD_CHARGE', 'REWARD_CREDIT'] } } },
      _sum: { amountMicros: true },
    });
    return -(sum._sum.amountMicros ?? 0n);
  }

  async advertiser(userId: string) {
    const advertiser = await this.db.advertiser.findUnique({
      where: { userId },
      include: { campaigns: { orderBy: { createdAt: 'desc' }, take: 50 }, missions: { orderBy: { createdAt: 'desc' }, take: 50 } },
    });
    if (!advertiser) throw new NotFoundException('Compte annonceur introuvable');
    const campaigns = await Promise.all(advertiser.campaigns.map(async (c) => {
      const [impressions, clicks, completions, spent] = await Promise.all([
        this.db.adImpression.count({ where: { campaignId: c.id, viewedAt: { not: null } } }),
        this.db.adImpression.count({ where: { campaignId: c.id, clickedAt: { not: null } } }),
        this.db.rewardSession.count({ where: { campaignId: c.id, completedAt: { not: null } } }),
        this.spent(`campaign:${c.id}`),
      ]);
      const results = clicks + completions;
      return {
        id: c.id, name: c.name, impressions, clicks, completions, spentMicros: spent.toString(),
        clickRate: impressions ? Math.round((clicks / impressions) * 10_000) / 100 : 0,
        costPerResultMicros: results ? (spent / BigInt(results)).toString() : null,
      };
    }));
    const missions = await Promise.all(advertiser.missions.map(async (m) => ({
      id: m.id, title: m.title,
      validated: await this.db.missionParticipation.count({ where: { missionId: m.id, status: 'APPROVED' } }),
      spentMicros: (await this.spent(`mission:${m.id}`)).toString(),
    })));
    return { campaigns, missions };
  }

  async platform(adminId: string) {
    const admins = (this.config.get<string>('ADMIN_USER_IDS') ?? '').split(',').map((v) => v.trim());
    if (!admins.includes(adminId)) throw new ForbiddenException('Réservé aux administrateurs');
    const [balances, revenue, payouts, alerts] = await Promise.all([
      this.db.ledgerAccount.groupBy({ by: ['kind'], _sum: { balanceMicros: true } }),
      this.db.ledgerEntry.findMany({
        where: { account: { kind: 'PLATFORM_REVENUE' }, createdAt: { gt: new Date(Date.now() - 30 * 86_400_000) } },
        select: { amountMicros: true, transaction: { select: { source: true } } }, take: 100_000,
      }),
      this.db.payment.count({ where: { status: 'PENDING' } }),
      this.db.fraudAlert.count({ where: { createdAt: { gt: new Date(Date.now() - 86_400_000) } } }),
    ]);
    const bySource: Record<string, bigint> = {};
    for (const row of revenue) bySource[row.transaction.source] = (bySource[row.transaction.source] ?? 0n) + row.amountMicros;
    return {
      balances: balances.map((b) => ({ kind: b.kind, micros: (b._sum.balanceMicros ?? 0n).toString() })),
      revenue30Days: Object.entries(bySource).map(([source, v]) => ({ source, micros: v.toString() })),
      pendingPayments: payouts, fraudAlerts24h: alerts,
    };
  }
}
