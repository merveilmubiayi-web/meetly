import { createHash } from 'node:crypto';

export type AccountKind =
  | 'USER_PENDING' | 'USER_AVAILABLE' | 'USER_HELD' | 'USER_PAYOUT_IN_PROGRESS'
  | 'ADVERTISER_BUDGET' | 'PLATFORM_REVENUE' | 'PAYMENT_CLEARING' | 'USER_CREDITS';

export type TransactionType =
  | 'DEPOSIT' | 'REWARD_CREDIT' | 'REWARD_RELEASE' | 'HOLD' | 'HOLD_RELEASE'
  | 'PAYOUT_REQUEST' | 'PAYOUT_CONFIRM' | 'PAYOUT_FAIL' | 'REVERSAL' | 'AD_CHARGE' | 'PURCHASE';

export interface AccountRef { kind: AccountKind; ownerKey: string; currency: string }
export interface Leg { account: AccountRef; amountMicros: bigint }
export interface PostRequest {
  idempotencyKey: string;
  type: TransactionType;
  source: string;
  externalRef?: string;
  reversesId?: string;
  legs: Leg[];
}

/** Parts en points de base (10 000 = 100 %). */
export const AD_CREATOR_BPS = 5000; // publicité : 50 / 50
export const GIFT_CREATOR_BPS = 7000; // cadeaux : 70 / 30

/** Le créateur est arrondi vers le bas, le reste va à Meetly : rien ne se perd. */
export function splitShare(totalMicros: bigint, creatorBps: number) {
  if (totalMicros < 0n || !Number.isInteger(creatorBps) || creatorBps < 0 || creatorBps > 10000) {
    throw new RangeError('Partage invalide');
  }
  const creator = (totalMicros * BigInt(creatorBps)) / 10000n;
  return { creator, platform: totalMicros - creator };
}

export const accountKey = (a: AccountRef) => `${a.kind}:${a.ownerKey}:${a.currency}`;

export function validatePost(req: PostRequest): void {
  if (!req.idempotencyKey || req.idempotencyKey.length > 128) throw new RangeError('Clé d’idempotence invalide');
  if (req.legs.length < 2) throw new RangeError('Au moins deux écritures sont requises');
  if (req.legs.some((l) => l.amountMicros === 0n)) throw new RangeError('Montant nul');
  if (req.legs.reduce((s, l) => s + l.amountMicros, 0n) !== 0n) throw new RangeError('Somme non nulle');
  if (new Set(req.legs.map((l) => l.account.currency)).size !== 1) throw new RangeError('Devises mélangées');
  if (new Set(req.legs.map((l) => accountKey(l.account))).size !== req.legs.length) {
    throw new RangeError('Compte répété');
  }
}

/** Même demande => même empreinte, quel que soit l’ordre des écritures. */
export function requestHash(req: PostRequest): string {
  const legs = req.legs.map((l) => [accountKey(l.account), l.amountMicros.toString()]).sort();
  return createHash('sha256')
    .update(JSON.stringify([req.type, req.source, req.externalRef ?? null, req.reversesId ?? null, legs]))
    .digest('hex');
}
