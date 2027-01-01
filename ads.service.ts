import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AdCampaign, CampaignStatus } from '@prisma/client';
import { DatabaseService } from '../database/database.service';
import { LedgerService } from '../ledger/ledger.service';
import { ownsAsset } from './ad-asset';
import { CreateAdvertiserDto, CreateCampaignDto } from './ads.dto';

const CURRENCY = 'USD';
const advertiserAccount = (id: string) => ({ kind: 'ADVERTISER_BUDGET' as const, ownerKey: id, currency: CURRENCY });
const campaignAccount = (id: string) => ({ kind: 'ADVERTISER_BUDGET' as const, ownerKey: `campaign:${id}`, currency: CURRENCY });
// BigInt n'est pas sérialisable en JSON.
const view = (c: AdCampaign) => ({ ...c, budgetMicros: c.budgetMicros.toString() });

@Injectable()
export class AdsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly ledger: LedgerService,
    private readonly config: ConfigService,
  ) {}

  async createAdvertiser(userId: string, dto: CreateAdvertiserDto) {
    const existing = await this.db.advertiser.findUnique({ where: { userId } });
    if (existing) throw new ConflictException('Compte annonceur déjà créé');
    return this.db.advertiser.create({
      data: { userId, companyName: dto.companyName, description: dto.description, website: dto.website },
    });
  }

  async me(userId: string) {
    const advertiser = await this.advertiser(userId);
    const available = await this.ledger.balance(advertiserAccount(advertiser.id));
    return { ...advertiser, availableMicros: available.toString() };
  }

  async createCampaign(userId: string, dto: CreateCampaignDto) {
    const advertiser = await this.advertiser(userId);
    if (dto.endsAt <= dto.startsAt || dto.endsAt <= new Date()) throw new BadRequestException('Période invalide');
    if (!ownsAsset(dto.imageUrl, userId) || !ownsAsset(dto.videoUrl, userId)) throw new BadRequestException('Fichier non autorisé');
    return view(await this.db.adCampaign.create({
      data: {
        advertiserId: advertiser.id, name: dto.name, currency: CURRENCY,
        budgetMicros: BigInt(dto.budgetCents) * 10_000n, startsAt: dto.startsAt, endsAt: dto.endsAt,
        headline: dto.headline, imageUrl: dto.imageUrl, linkUrl: dto.linkUrl,
        rewarded: dto.rewarded, videoUrl: dto.videoUrl, durationSeconds: dto.durationSeconds,
      },
    }));
  }

  async listCampaigns(userId: string) {
    const advertiser = await this.advertiser(userId);
    const rows = await this.db.adCampaign.findMany({
      where: { advertiserId: advertiser.id }, orderBy: { createdAt: 'desc' }, take: 100,
    });
    return rows.map(view);
  }

  /** Réserve le budget avant tout examen : une campagne non financée n'avance pas. */
  async submit(userId: string, campaignId: string) {
    const campaign = await this.owned(userId, campaignId);
    if (campaign.status === 'PENDING_REVIEW') return view(campaign);
    if (campaign.status !== 'DRAFT') throw new ConflictException('Campagne déjà traitée');
    if (!campaign.headline) throw new BadRequestException('Ajoutez un titre à l’annonce');
    if (campaign.rewarded && (!campaign.videoUrl || !campaign.durationSeconds)) {
      throw new BadRequestException('Une campagne récompensée exige une vidéo et sa durée');
    }
    await this.ledger.post({
      idempotencyKey: `campaign-reserve:${campaign.id}`,
      type: 'HOLD', source: 'campaign', externalRef: campaign.id,
      legs: [
        { account: advertiserAccount(campaign.advertiserId), amountMicros: -campaign.budgetMicros },
        { account: campaignAccount(campaign.id), amountMicros: campaign.budgetMicros },
      ],
    });
    return this.move(campaign.id, ['DRAFT'], 'PENDING_REVIEW');
  }

  pause(userId: string, id: string) { return this.owned(userId, id).then(() => this.move(id, ['ACTIVE', 'APPROVED'], 'PAUSED')); }
  resume(userId: string, id: string) { return this.owned(userId, id).then(() => this.move(id, ['PAUSED'], 'APPROVED')); }

  /** Arrête la campagne et rend le budget non dépensé. Peut être rejoué. */
  async end(userId: string, id: string) {
    const campaign = await this.owned(userId, id);
    const result = campaign.status === 'ENDED'
      ? view(campaign)
      : await this.move(id, ['APPROVED', 'ACTIVE', 'PAUSED'], 'ENDED');
    const remaining = await this.ledger.balance(campaignAccount(id));
    if (remaining > 0n) {
      await this.ledger.post({
        idempotencyKey: `campaign-close:${id}`,
        type: 'HOLD_RELEASE', source: 'campaign', externalRef: id,
        legs: [
          { account: campaignAccount(id), amountMicros: -remaining },
          { account: advertiserAccount(campaign.advertiserId), amountMicros: remaining },
        ],
      });
    }
    return result;
  }

  async pendingReview(adminId: string) {
    const admins = (this.config.get<string>('ADMIN_USER_IDS') ?? '').split(',').map((v) => v.trim()).filter(Boolean);
    if (!admins.includes(adminId)) throw new ForbiddenException('Réservé aux administrateurs');
    const rows = await this.db.adCampaign.findMany({
      where: { status: 'PENDING_REVIEW' }, orderBy: { createdAt: 'asc' }, take: 100,
      include: { advertiser: { select: { companyName: true } } },
    });
    return rows.map((r) => ({ ...r, budgetMicros: r.budgetMicros.toString() }));
  }

  async review(adminId: string, campaignId: string, decision: 'APPROVED' | 'REJECTED') {
    const admins = (this.config.get<string>('ADMIN_USER_IDS') ?? '').split(',').map((v) => v.trim()).filter(Boolean);
    if (!admins.includes(adminId)) throw new ForbiddenException('Réservé aux administrateurs');
    const campaign = await this.db.adCampaign.findUnique({ where: { id: campaignId } });
    if (!campaign) throw new NotFoundException('Campagne introuvable');
    // Rejouer un refus termine une libération de budget interrompue.
    const result = campaign.status === 'REJECTED' && decision === 'REJECTED'
      ? view(campaign)
      : await this.move(campaignId, ['PENDING_REVIEW'], decision);
    if (decision === 'REJECTED') {
      await this.ledger.post({
        idempotencyKey: `campaign-release:${campaign.id}`,
        type: 'HOLD_RELEASE', source: 'campaign', externalRef: campaign.id,
        legs: [
          { account: campaignAccount(campaign.id), amountMicros: -campaign.budgetMicros },
          { account: advertiserAccount(campaign.advertiserId), amountMicros: campaign.budgetMicros },
        ],
      });
    }
    return result;
  }

  private async move(id: string, from: CampaignStatus[], to: CampaignStatus) {
    const changed = await this.db.adCampaign.updateMany({ where: { id, status: { in: from } }, data: { status: to } });
    if (!changed.count) throw new ConflictException('Action impossible dans l’état actuel');
    return view(await this.db.adCampaign.findUniqueOrThrow({ where: { id } }));
  }

  private async advertiser(userId: string) {
    const advertiser = await this.db.advertiser.findUnique({ where: { userId } });
    if (!advertiser) throw new NotFoundException('Compte annonceur introuvable');
    return advertiser;
  }

  private async owned(userId: string, campaignId: string) {
    const advertiser = await this.advertiser(userId);
    const campaign = await this.db.adCampaign.findFirst({ where: { id: campaignId, advertiserId: advertiser.id } });
    if (!campaign) throw new NotFoundException('Campagne introuvable');
    return campaign;
  }
}
