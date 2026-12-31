import { Injectable, ServiceUnavailableException } from '@nestjs/common';

export interface ProviderRequest { reference: string; amountMicros: bigint; phone: string }
export interface ProviderEvent { reference: string; amountMicros: bigint; success: boolean }

/**
 * SEUL FICHIER À COMPLÉTER pour brancher AvadaPay ou CinetPay.
 * - ready() : vrai quand les clés sont présentes dans l'environnement.
 * - collect() / payout() : appeler l'API et renvoyer son identifiant.
 * - parseWebhook() : VÉRIFIER LA SIGNATURE, puis traduire la notification.
 */
@Injectable()
export class PaymentProvider {
  ready(): boolean { return false; }

  async collect(_request: ProviderRequest): Promise<string> { void _request; return this.missing(); }

  async payout(_request: ProviderRequest): Promise<string> { void _request; return this.missing(); }

  async parseWebhook(_body: unknown, _headers: Record<string, unknown>): Promise<ProviderEvent> { void _body; void _headers; return this.missing(); }

  private missing(): never {
    throw new ServiceUnavailableException('Aucun prestataire de paiement n’est encore branché');
  }
}
