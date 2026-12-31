import { ForbiddenException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DatabaseService } from '../database/database.service';

const MAX_ALERTS = 5;

/** Contrôles de base avant toute action rémunérée. */
@Injectable()
export class FraudService {
  constructor(private readonly db: DatabaseService, private readonly config: ConfigService) {}

  async assertAllowed(userId: string): Promise<void> {
    const blocked = (this.config.get<string>('FRAUD_BLOCKED_USER_IDS') ?? '').split(',').map((v) => v.trim());
    const hours = Number(this.config.get<string>('FRAUD_MIN_ACCOUNT_HOURS') ?? '24');
    const user = await this.db.user.findUnique({ where: { id: userId }, select: { createdAt: true } });
    const alerts = await this.db.fraudAlert.count({ where: { userId, createdAt: { gt: new Date(Date.now() - 86_400_000) } } });
    if (!user || blocked.includes(userId) || alerts >= MAX_ALERTS || Date.now() - user.createdAt.getTime() < hours * 3_600_000) {
      throw new ForbiddenException('Récompenses indisponibles pour ce compte pour le moment. Contactez l’assistance.');
    }
  }

  async report(userId: string, reason: string): Promise<void> {
    await this.db.fraudAlert.create({ data: { userId, reason } });
  }
}
