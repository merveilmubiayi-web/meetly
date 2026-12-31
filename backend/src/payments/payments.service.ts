import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Payment } from '@prisma/client';
import { DatabaseService } from '../database/database.service';
import { AccountKind, GIFT_CREATOR_BPS, splitShare } from '../ledger/ledger.rules';
import { LedgerService } from '../ledger/ledger.service';
import { PaymentProvider } from './payment-provider';
import { PaymentDto, TopUpDto } from './payments.dto';

export const GIFTS: Record<string, { label: string; micros: bigint }> = {
  rose: { label: '🌹 Rose', micros: 100_000n },
  coeur: { label: '💜 Cœur', micros: 500_000n },
  couronne: { label: '👑 Couronne', micros: 2_000_000n },
};
const MONTH_MS = 30 * 86_400_000;
const PLATFORM = { kind: 'PLATFORM_REVENUE' as const, ownerKey: 'platform', currency: 'USD' };
const CLEARING = { kind: 'PAYMENT_CLEARING' as const, ownerKey: 'platform', currency: 'USD' };
const acc = (kind: AccountKind, ownerKey: string) => ({ kind, ownerKey, currency: 'USD' });
const move = (from: ReturnType<typeof acc>, to: ReturnType<typeof acc>, amount: bigint) =>
  [{ account: from, amountMicros: -amount }, { account: to, amountMicros: amount }];

@Injectable()
export class PaymentsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly ledger: LedgerService,
    private readonly config: ConfigService,
    private readonly provider: PaymentProvider,
  ) {}

  private enabled() { return this.config.get('PAYMENTS_ENABLED') === 'true'; }

  private assertEnabled() {
    if (!this.enabled()) throw new ServiceUnavailableException('Les paiements ne sont pas encore ouverts');
  }

  private assertAdmin(userId: string) {
    const admins = (this.config.get<string>('ADMIN_USER_IDS') ?? '').split(',').map((v) => v.trim());
    if (!admins.includes(userId)) throw new ForbiddenException('Réservé aux administrateurs');
  }

  private price(name: string, fallback: string) {
    const value = this.config.get<string>(name) ?? fallback;
    if (!/^[1-9]\d{0,11}$/.test(value)) throw new Error(`${name} invalide`);
    return BigInt(value);
  }

  async wallet(userId: string) {
    const [credits, available, pending, held, premium, payments] = await Promise.all([
      this.ledger.balance(acc('USER_CREDITS', userId)),
      this.ledger.balance(acc('USER_AVAILABLE', userId)),
      this.ledger.balance(acc('USER_PENDING', userId)),
      this.ledger.balance(acc('USER_PAYOUT_IN_PROGRESS', userId)),
      this.db.purchase.findFirst({ where: { userId, kind: 'PREMIUM', expiresAt: { gt: new Date() } }, orderBy: { expiresAt: 'desc' } }),
      this.db.payment.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 30 }),
    ]);
    return {
      enabled: this.enabled() && this.provider.ready(),
      creditsMicros: credits.toString(), availableMicros: available.toString(),
      pendingMicros: pending.toString(), payoutMicros: held.toString(),
      premiumUntil: premium?.expiresAt ?? null,
      minPayoutMicros: this.price('MIN_PAYOUT_MICROS', '5000000').toString(),
      payments: payments.map((p) => ({ id: p.id, purpose: p.purpose, status: p.status, amountMicros: p.amountMicros.toString(), createdAt: p.createdAt })),
    };
  }

  private async open(userId: string, dto: PaymentDto, purpose: Payment['purpose']) {
    this.assertEnabled();
    if (!this.provider.ready()) throw new ServiceUnavailableException('Aucun prestataire de paiement n’est encore branché');
    const amountMicros = BigInt(dto.amountCents) * 10_000n;
    const existing = await this.db.payment.findUnique({ where: { userId_clientKey: { userId, clientKey: dto.clientKey } } });
    if (existing) return { payment: existing, replayed: true };
    const payment = await this.db.payment.create({ data: { userId, clientKey: dto.clientKey, purpose, amountMicros, phone: dto.phone } });
    return { payment, replayed: false };
  }

  async topUp(userId: string, dto: TopUpDto) {
    if (dto.purpose === 'AD_BUDGET' && !(await this.db.advertiser.findUnique({ where: { userId } }))) {
      throw new NotFoundException('Compte annonceur introuvable');
    }
    const { payment, replayed } = await this.open(userId, dto, dto.purpose);
    if (!replayed) {
      const providerRef = await this.provider.collect({ reference: payment.id, amountMicros: payment.amountMicros, phone: payment.phone });
      await this.db.payment.update({ where: { id: payment.id }, data: { providerRef } });
    }
    return { id: payment.id, status: payment.status };
  }

  async payout(userId: string, dto: PaymentDto) {
    if (BigInt(dto.amountCents) * 10_000n < this.price('MIN_PAYOUT_MICROS', '5000000')) {
      throw new BadRequestException('Montant inférieur au minimum de retrait');
    }
    const { payment, replayed } = await this.open(userId, dto, 'PAYOUT');
    if (replayed) return { id: payment.id, status: payment.status };
    try {
      await this.ledger.post({
        idempotencyKey: `payout:${payment.id}`, type: 'PAYOUT_REQUEST', source: 'payout', externalRef: payment.id,
        legs: move(acc('USER_AVAILABLE', userId), acc('USER_PAYOUT_IN_PROGRESS', userId), payment.amountMicros),
      });
    } catch (error) {
      await this.db.payment.update({ where: { id: payment.id }, data: { status: 'FAILED' } });
      throw error;
    }
    // Si l'appel échoue, on NE rembourse PAS : l'argent est peut-être parti. Le statut reste en attente.
    const providerRef = await this.provider.payout({ reference: payment.id, amountMicros: payment.amountMicros, phone: payment.phone });
    await this.db.payment.update({ where: { id: payment.id }, data: { providerRef } });
    return { id: payment.id, status: 'PENDING' };
  }

  /** Seule la notification signée du prestataire confirme un paiement. */
  async webhook(body: unknown, headers: Record<string, unknown>) {
    const event = await this.provider.parseWebhook(body, headers);
    const payment = await this.db.payment.findUnique({ where: { id: event.reference } });
    if (!payment) throw new NotFoundException('Paiement inconnu');
    if (event.amountMicros !== payment.amountMicros) throw new BadRequestException('Montant différent');
    const status = event.success ? 'SUCCEEDED' as const : 'FAILED' as const;
    if (payment.status !== 'PENDING') {
      if (payment.status !== status) throw new ConflictException('Résultat contradictoire');
      return { received: true };
    }
    const amount = payment.amountMicros;
    let legs;
    if (payment.purpose === 'PAYOUT') {
      const held = acc('USER_PAYOUT_IN_PROGRESS', payment.userId);
      legs = move(held, event.success ? CLEARING : acc('USER_AVAILABLE', payment.userId), amount);
    } else if (event.success) {
      if (payment.purpose === 'CREDITS') legs = move(CLEARING, acc('USER_CREDITS', payment.userId), amount);
      else {
        const advertiser = await this.db.advertiser.findUniqueOrThrow({ where: { userId: payment.userId } });
        legs = move(CLEARING, acc('ADVERTISER_BUDGET', advertiser.id), amount);
      }
    }
    if (legs) {
      // La même clé avec un résultat différent est refusée par le registre.
      await this.ledger.post({
        idempotencyKey: `settle:${payment.id}`,
        type: payment.purpose !== 'PAYOUT' ? 'DEPOSIT' : event.success ? 'PAYOUT_CONFIRM' : 'PAYOUT_FAIL',
        source: 'provider', externalRef: payment.id, legs,
      });
    }
    await this.db.payment.updateMany({ where: { id: payment.id, status: 'PENDING' }, data: { status } });
    return { received: true };
  }

  async gift(userId: string, clientKey: string, creatorId: string, code: string) {
    this.assertEnabled();
    const gift = GIFTS[code];
    if (!gift) throw new BadRequestException('Cadeau inconnu');
    if (creatorId === userId) throw new BadRequestException('Impossible de s’offrir un cadeau');
    await this.assertUser(creatorId);
    const share = splitShare(gift.micros, GIFT_CREATOR_BPS);
    await this.ledger.post({
      idempotencyKey: `gift:${userId}:${clientKey}`, type: 'PURCHASE', source: 'gift', externalRef: code,
      legs: [
        { account: acc('USER_CREDITS', userId), amountMicros: -gift.micros },
        { account: acc('USER_PENDING', creatorId), amountMicros: share.creator },
        { account: PLATFORM, amountMicros: share.platform },
      ],
    });
    return { label: gift.label };
  }

  premium(userId: string, clientKey: string) {
    return this.buy(userId, clientKey, 'PREMIUM', 'meetly', this.price('PREMIUM_PRICE_MICROS', '2990000'), 0);
  }

  async subscribe(userId: string, clientKey: string, creatorId: string) {
    if (creatorId === userId) throw new BadRequestException('Impossible de s’abonner à soi-même');
    await this.assertUser(creatorId);
    return this.buy(userId, clientKey, 'CREATOR', creatorId, this.price('CREATOR_SUB_PRICE_MICROS', '1000000'), GIFT_CREATOR_BPS);
  }

  async badge(userId: string) {
    const open = await this.db.purchase.findFirst({ where: { userId, kind: 'BADGE', status: { in: ['REVIEW', 'APPROVED'] } } });
    if (open) return { id: open.id, expiresAt: null };
    // Clé liée au nombre de refus : deux demandes simultanées ne débitent qu'une fois.
    const refunded = await this.db.purchase.count({ where: { userId, kind: 'BADGE', status: 'REFUNDED' } });
    return this.buy(userId, `badge-${refunded}`, 'BADGE', 'badge', this.price('BADGE_PRICE_MICROS', '10000000'), 0);
  }

  /** Achat avec des crédits. Pas de renouvellement automatique : Mobile Money ne le permet pas ici. */
  private async buy(userId: string, clientKey: string, kind: string, targetId: string, amount: bigint, creatorBps: number) {
    this.assertEnabled();
    const key = `buy:${userId}:${clientKey}`;
    const share = splitShare(amount, creatorBps);
    const posted = await this.ledger.post({
      idempotencyKey: key, type: 'PURCHASE', source: kind.toLowerCase(), externalRef: targetId,
      legs: [
        { account: acc('USER_CREDITS', userId), amountMicros: -amount },
        ...(share.creator > 0n ? [{ account: acc('USER_PENDING', targetId), amountMicros: share.creator }] : []),
        { account: PLATFORM, amountMicros: share.platform },
      ],
    });
    // L'achat porte l'identifiant de la transaction : un rejeu ne crée pas de doublon.
    const existing = await this.db.purchase.findUnique({ where: { id: posted.id } });
    if (existing) return { id: existing.id, expiresAt: existing.expiresAt };
    const current = await this.db.purchase.findFirst({
      where: { userId, kind, targetId, expiresAt: { gt: new Date() } }, orderBy: { expiresAt: 'desc' },
    });
    const expiresAt = kind === 'BADGE' ? null : new Date((current?.expiresAt?.getTime() ?? Date.now()) + MONTH_MS);
    await this.db.purchase.createMany({
      data: [{ id: posted.id, userId, kind, targetId, amountMicros: amount, status: kind === 'BADGE' ? 'REVIEW' : 'ACTIVE', expiresAt }],
      skipDuplicates: true,
    });
    return { id: posted.id, expiresAt };
  }

  async badgeRequests(adminId: string) {
    this.assertAdmin(adminId);
    const rows = await this.db.purchase.findMany({ where: { kind: 'BADGE', status: 'REVIEW' }, orderBy: { createdAt: 'asc' }, take: 100 });
    return rows.map((r) => ({ id: r.id, userId: r.userId, createdAt: r.createdAt }));
  }

  /** Accepte (badge dans les deux bases) ou refuse et rembourse. Peut être rejoué. */
  async decideBadge(adminId: string, id: string, approve: boolean) {
    this.assertAdmin(adminId);
    const request = await this.db.purchase.findFirst({ where: { id, kind: 'BADGE' } });
    if (!request) throw new NotFoundException('Demande introuvable');
    const status = approve ? 'APPROVED' : 'REFUNDED';
    if (request.status !== 'REVIEW' && request.status !== status) throw new ConflictException('Demande déjà traitée');
    if (approve) {
      await this.setSupabaseBadge(request.userId);
      await this.db.user.update({ where: { id: request.userId }, data: { isVerified: true } });
    } else {
      await this.ledger.reverse(request.id, `badge-refund:${request.id}`, 'badge');
    }
    await this.db.purchase.update({ where: { id }, data: { status } });
    return { id, status };
  }

  /** Passe des gains « en attente » à « disponible » après contrôle humain. */
  async release(adminId: string, clientKey: string, userId: string, amountCents: number) {
    this.assertAdmin(adminId);
    await this.ledger.post({
      idempotencyKey: `release:${clientKey}`, type: 'REWARD_RELEASE', source: 'admin', externalRef: adminId,
      legs: move(acc('USER_PENDING', userId), acc('USER_AVAILABLE', userId), BigInt(amountCents) * 10_000n),
    });
    return { released: true };
  }

  private async assertUser(id: string) {
    if (!(await this.db.user.findUnique({ where: { id }, select: { id: true } }))) throw new NotFoundException('Compte introuvable');
  }

  private async setSupabaseBadge(userId: string) {
    const url = this.config.get<string>('SUPABASE_URL');
    const key = this.config.get<string>('SUPABASE_SERVICE_ROLE_KEY');
    if (!url || !key) throw new ServiceUnavailableException('Configuration Supabase manquante');
    const response = await fetch(`${url}/rest/v1/profiles?id=eq.${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_verified: true }), signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new ServiceUnavailableException('Badge non enregistré, réessayez');
  }
}
