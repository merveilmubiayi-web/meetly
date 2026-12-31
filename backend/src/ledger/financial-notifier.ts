import { Injectable, Logger } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import type { PostRequest } from './ledger.rules';

const MESSAGES: Record<string, string> = {
  REWARD_CREDIT: 'Récompense enregistrée, en attente de validation.',
  REWARD_RELEASE: 'Vos gains sont maintenant disponibles.',
  DEPOSIT: 'Votre recharge est confirmée.',
  PAYOUT_REQUEST: 'Votre demande de retrait est enregistrée.',
  PAYOUT_CONFIRM: 'Votre retrait a été payé.',
  PAYOUT_FAIL: 'Votre retrait a échoué. Le montant est de nouveau disponible.',
  PURCHASE: 'Achat confirmé sur Meetly.',
  REVERSAL: 'Une opération de votre portefeuille a été corrigée.',
};

/** Notification envoyée seulement après une écriture confirmée. Un échec ne touche jamais l'argent. */
@Injectable()
export class FinancialNotifier {
  private readonly logger = new Logger(FinancialNotifier.name);
  constructor(private readonly db: DatabaseService) {}

  async notify(request: PostRequest): Promise<void> {
    const body = MESSAGES[request.type];
    if (!body) return; // AD_CHARGE : trop fréquent pour notifier
    try {
      const users = [...new Set(request.legs.filter((l) => l.account.kind.startsWith('USER_')).map((l) => l.account.ownerKey))];
      if (!users.length) return;
      const tokens = await this.db.pushToken.findMany({ where: { userId: { in: users } }, select: { token: true }, take: 100 });
      if (!tokens.length) return;
      await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(tokens.map(({ token }) => ({ to: token, title: 'Meetly', body }))),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      this.logger.warn(`Notification non envoyée : ${(error as Error).message}`);
    }
  }
}
