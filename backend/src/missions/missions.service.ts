import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FraudService } from '../fraud/fraud.service';
import type { Mission, MissionParticipation } from '@prisma/client';
import { DatabaseService } from '../database/database.service';
import { LedgerService } from '../ledger/ledger.service';
import { CreateMissionDto, ParticipateDto } from './missions.dto';

const usd = (kind: 'ADVERTISER_BUDGET' | 'USER_PENDING' | 'PLATFORM_REVENUE', ownerKey: string) => ({ kind, ownerKey, currency: 'USD' });
const budgetOf = (id: string) => usd('ADVERTISER_BUDGET', `mission:${id}`);
const VISIT_MS = 10_000;
const list = (value?: string) => (value ?? '').split(',').map((v) => v.trim()).filter(Boolean);

@Injectable()
export class MissionsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly ledger: LedgerService,
    private readonly config: ConfigService,
    private readonly fraud?: FraudService,
  ) {}

  private assertTester(userId: string) {
    if (this.config.get('REWARDS_ENABLED') !== 'true' || !list(this.config.get('REWARDS_ALLOWED_USER_IDS')).includes(userId)) {
      throw new ForbiddenException('Missions indisponibles');
    }
  }

  private assertAdmin(userId: string) {
    if (!list(this.config.get('ADMIN_USER_IDS')).includes(userId)) throw new ForbiddenException('Réservé aux administrateurs');
  }

  async create(userId: string, dto: CreateMissionDto) {
    const advertiser = await this.advertiser(userId);
    if (dto.endsAt <= new Date()) throw new BadRequestException('Date de fin invalide');
    const quiz = dto.kind === 'QUIZ';
    if (quiz && (!dto.choices || dto.choices.length < 2 || dto.correctIndex === undefined || dto.correctIndex >= dto.choices.length)) {
      throw new BadRequestException('Un quiz exige des choix et une bonne réponse');
    }
    if (dto.kind === 'VISIT' && !dto.linkUrl) throw new BadRequestException('Une visite exige un lien');
    const survey = dto.kind === 'SURVEY';
    if (survey && (!dto.choices || dto.choices.length < 2)) throw new BadRequestException('Un sondage exige au moins deux choix');
    const bps = this.config.get<string>('MISSION_FEE_BPS') ?? '2000'; // 20 %, valeur de test
    if (!/^\d{1,4}$/.test(bps)) throw new Error('MISSION_FEE_BPS invalide');
    const reward = BigInt(dto.rewardCents) * 10_000n;
    const mission = await this.db.mission.create({
      data: {
        advertiserId: advertiser.id, kind: dto.kind, title: dto.title, description: dto.description,
        linkUrl: dto.linkUrl, choices: quiz || survey ? dto.choices! : [], correctIndex: quiz ? dto.correctIndex : null,
        rewardMicros: reward, feeMicros: (reward * BigInt(bps)) / 10_000n,
        maxParticipants: dto.maxParticipants, endsAt: dto.endsAt,
      },
    });
    return this.view(mission);
  }

  async mine(userId: string) {
    const advertiser = await this.advertiser(userId);
    const rows = await this.db.mission.findMany({ where: { advertiserId: advertiser.id }, orderBy: { createdAt: 'desc' }, take: 100 });
    return rows.map((m) => this.view(m));
  }

  async pendingReview(adminId: string) {
    this.assertAdmin(adminId);
    const rows = await this.db.mission.findMany({ where: { status: 'PENDING_REVIEW' }, orderBy: { createdAt: 'asc' }, take: 100 });
    return rows.map((m) => this.view(m));
  }

  /** Résultats agrégés d'un sondage : jamais qui a répondu quoi. */
  async results(userId: string, id: string) {
    const mission = await this.owned(userId, id);
    const rows = await this.db.missionParticipation.groupBy({ by: ['answerIndex'], where: { missionId: id, status: 'APPROVED' }, _count: true });
    return mission.choices.map((choice, i) => ({ choice, answers: rows.find((r) => r.answerIndex === i)?._count ?? 0 }));
  }

  /** Réserve (récompense + frais) × participants avant l'examen. */
  async submit(userId: string, id: string) {
    const mission = await this.owned(userId, id);
    if (mission.status === 'PENDING_REVIEW') return this.view(mission);
    if (mission.status !== 'DRAFT') throw new ConflictException('Mission déjà traitée');
    const total = (mission.rewardMicros + mission.feeMicros) * BigInt(mission.maxParticipants);
    await this.ledger.post({
      idempotencyKey: `mission-reserve:${id}`, type: 'HOLD', source: 'mission', externalRef: id,
      legs: [
        { account: usd('ADVERTISER_BUDGET', mission.advertiserId), amountMicros: -total },
        { account: budgetOf(id), amountMicros: total },
      ],
    });
    await this.db.mission.updateMany({ where: { id, status: 'DRAFT' }, data: { status: 'PENDING_REVIEW' } });
    return this.view({ ...mission, status: 'PENDING_REVIEW' });
  }

  async review(adminId: string, id: string, approve: boolean) {
    this.assertAdmin(adminId);
    const status = approve ? 'APPROVED' : 'REJECTED';
    const mission = await this.db.mission.findUnique({ where: { id } });
    if (!mission) throw new NotFoundException('Mission introuvable');
    if (mission.status !== status) {
      const changed = await this.db.mission.updateMany({ where: { id, status: 'PENDING_REVIEW' }, data: { status } });
      if (!changed.count) throw new ConflictException('Action impossible');
    }
    if (!approve) await this.release(mission);
    return { id, status };
  }

  async available(userId: string) {
    this.assertTester(userId);
    const rows = await this.db.mission.findMany({
      where: {
        status: 'APPROVED', endsAt: { gt: new Date() }, advertiser: { userId: { not: userId } },
        participations: { none: { userId, status: { not: 'PENDING' } } },
      },
      take: 30,
    });
    // La bonne réponse ne quitte jamais le serveur.
    return rows.map((m) => ({
      id: m.id, kind: m.kind, title: m.title, description: m.description, choices: m.choices, linkUrl: m.linkUrl,
      rewardMicros: m.rewardMicros.toString(),
    }));
  }

  async participate(userId: string, id: string, dto: ParticipateDto) {
    this.assertTester(userId);
    await this.fraud?.assertAllowed(userId);
    const mission = await this.db.mission.findFirst({
      where: { id, status: 'APPROVED', endsAt: { gt: new Date() }, advertiser: { userId: { not: userId } } },
    });
    if (!mission) throw new NotFoundException('Mission indisponible');
    const quiz = mission.kind === 'QUIZ';
    const survey = mission.kind === 'SURVEY';
    const visit = mission.kind === 'VISIT';
    if ((quiz || survey) && dto.answerIndex === undefined) throw new BadRequestException('Réponse manquante');
    if (survey && (!dto.consent || dto.answerIndex! >= mission.choices.length)) throw new BadRequestException('Consentement ou réponse invalide');
    if (mission.kind === 'CREATIVE' && !dto.proofUrl) throw new BadRequestException('Réponse manquante');
    const right = !quiz || dto.answerIndex === mission.correctIndex;
    const participation = await this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${id}, 2))`;
      const existing = await tx.missionParticipation.findUnique({ where: { missionId_userId: { missionId: id, userId } } });
      if (existing) return existing; // une seule tentative
      const taken = await tx.missionParticipation.count({ where: { missionId: id, status: { not: 'REJECTED' } } });
      if (right && taken >= mission.maxParticipants) throw new ConflictException('Mission complète');
      return tx.missionParticipation.create({
        data: { missionId: id, userId, proofUrl: mission.kind === 'CREATIVE' ? dto.proofUrl : null, answerIndex: survey ? dto.answerIndex : null, status: right ? 'PENDING' : 'REJECTED' },
      });
    });
    // Visite : le premier appel ouvre la page, le second ne paie qu'après 10 secondes mesurées par le serveur.
    if (visit && participation.status === 'PENDING' && Date.now() - (participation.createdAt?.getTime() ?? Date.now()) < VISIT_MS) {
      return { status: 'STARTED' };
    }
    if ((quiz || survey || visit) && participation.status === 'PENDING') {
      await this.pay(mission, participation);
      return { status: 'APPROVED' };
    }
    return { status: participation.status };
  }

  /** Validation manuelle des défis créatifs. */
  async decide(adminId: string, participationId: string, approve: boolean) {
    this.assertAdmin(adminId);
    const row = await this.db.missionParticipation.findUnique({ where: { id: participationId }, include: { mission: true } });
    if (!row) throw new NotFoundException('Participation introuvable');
    if (row.status !== 'PENDING') return { status: row.status };
    if (approve) await this.pay(row.mission, row);
    else await this.db.missionParticipation.updateMany({ where: { id: row.id, status: 'PENDING' }, data: { status: 'REJECTED' } });
    return { status: approve ? 'APPROVED' : 'REJECTED' };
  }

  async pending(adminId: string) {
    this.assertAdmin(adminId);
    return this.db.missionParticipation.findMany({
      where: { status: 'PENDING', mission: { kind: 'CREATIVE' } }, orderBy: { createdAt: 'asc' }, take: 100,
      select: { id: true, userId: true, proofUrl: true, mission: { select: { title: true } } },
    });
  }

  /** Clôture : rend le budget non dépensé, seulement quand plus rien n'attend. */
  async close(userId: string, id: string) {
    const mission = await this.owned(userId, id);
    if (mission.status !== 'ENDED') {
      if (mission.status !== 'APPROVED') throw new ConflictException('Action impossible');
      await this.db.mission.updateMany({ where: { id, status: 'APPROVED' }, data: { status: 'ENDED' } });
    }
    const waiting = await this.db.missionParticipation.count({ where: { missionId: id, status: 'PENDING', mission: { kind: 'CREATIVE' } } });
    if (waiting) throw new ConflictException('Des participations attendent encore une décision');
    await this.release(mission);
    return { id, status: 'ENDED' };
  }

  private async pay(mission: Mission, participation: MissionParticipation) {
    await this.ledger.post({
      idempotencyKey: `mission:${participation.id}`, type: 'REWARD_CREDIT', source: 'mission', externalRef: participation.id,
      legs: [
        { account: budgetOf(mission.id), amountMicros: -(mission.rewardMicros + mission.feeMicros) },
        { account: usd('USER_PENDING', participation.userId), amountMicros: mission.rewardMicros },
        ...(mission.feeMicros > 0n ? [{ account: usd('PLATFORM_REVENUE', 'platform'), amountMicros: mission.feeMicros }] : []),
      ],
    });
    await this.db.missionParticipation.updateMany({ where: { id: participation.id, status: 'PENDING' }, data: { status: 'APPROVED' } });
  }

  private async release(mission: Mission) {
    const remaining = await this.ledger.balance(budgetOf(mission.id));
    if (remaining <= 0n) return;
    await this.ledger.post({
      idempotencyKey: `mission-close:${mission.id}`, type: 'HOLD_RELEASE', source: 'mission', externalRef: mission.id,
      legs: [
        { account: budgetOf(mission.id), amountMicros: -remaining },
        { account: usd('ADVERTISER_BUDGET', mission.advertiserId), amountMicros: remaining },
      ],
    });
  }

  private view(m: Mission) {
    return { ...m, rewardMicros: m.rewardMicros.toString(), feeMicros: m.feeMicros.toString() };
  }

  private async advertiser(userId: string) {
    const advertiser = await this.db.advertiser.findUnique({ where: { userId } });
    if (!advertiser) throw new NotFoundException('Compte annonceur introuvable');
    return advertiser;
  }

  private async owned(userId: string, id: string) {
    const advertiser = await this.advertiser(userId);
    const mission = await this.db.mission.findFirst({ where: { id, advertiserId: advertiser.id } });
    if (!mission) throw new NotFoundException('Mission introuvable');
    return mission;
  }
}
