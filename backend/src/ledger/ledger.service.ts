import { ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../database/database.service';
import { FinancialNotifier } from './financial-notifier';
import { AccountRef, PostRequest, accountKey, requestHash, validatePost } from './ledger.rules';

/** Seul point d’écriture du registre. Aucune route HTTP : réservé au code serveur. */
@Injectable()
export class LedgerService {
  constructor(private readonly db: DatabaseService, @Optional() private readonly notifier?: FinancialNotifier) {}

  async post(req: PostRequest): Promise<{ id: string; replayed: boolean }> {
    validatePost(req);
    const hash = requestHash(req);
    const existing = await this.findReplay(req.idempotencyKey, hash);
    if (existing) return existing;

    // Ordre fixe des comptes pour éviter les interblocages.
    const legs = [...req.legs].sort((a, b) => accountKey(a.account).localeCompare(accountKey(b.account)));
    try {
      const id = await this.db.$transaction(async (tx) => {
        const accountIds: string[] = [];
        for (const leg of legs) accountIds.push(await this.accountId(tx, leg.account));
        const created = await tx.ledgerTransaction.create({
          data: {
            type: req.type,
            idempotencyKey: req.idempotencyKey,
            requestHash: hash,
            entryCount: legs.length,
            source: req.source,
            externalRef: req.externalRef,
            reversesId: req.reversesId,
          },
          select: { id: true },
        });
        for (const [i, leg] of legs.entries()) {
          await tx.ledgerEntry.create({
            data: { transactionId: created.id, accountId: accountIds[i], amountMicros: leg.amountMicros },
          });
        }
        return created.id;
      });
      void this.notifier?.notify(req);
      return { id, replayed: false };
    } catch (error) {
      // Deux demandes identiques en même temps : la seconde relit la première.
      const replay = await this.findReplay(req.idempotencyKey, hash);
      if (replay) return replay;
      if (String(error).includes('ledger_balance_positive')) throw new ConflictException('Solde insuffisant');
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Opération déjà enregistrée');
      }
      throw error;
    }
  }

  /** Corrige par une opération inverse ; l’historique n’est jamais modifié. */
  async reverse(transactionId: string, idempotencyKey: string, source: string) {
    const original = await this.db.ledgerTransaction.findUnique({
      where: { id: transactionId },
      include: { entries: { include: { account: true } } },
    });
    if (!original) throw new NotFoundException('Transaction introuvable');
    if (original.type === 'REVERSAL') throw new ConflictException('Une correction ne s’annule pas');
    return this.post({
      idempotencyKey,
      type: 'REVERSAL',
      source,
      reversesId: original.id,
      legs: original.entries.map((e) => ({
        account: { kind: e.account.kind, ownerKey: e.account.ownerKey, currency: e.account.currency },
        amountMicros: -e.amountMicros,
      })),
    });
  }

  async balance(account: AccountRef): Promise<bigint> {
    const row = await this.db.ledgerAccount.findUnique({
      where: { kind_ownerKey_currency: account },
      select: { balanceMicros: true },
    });
    return row?.balanceMicros ?? 0n;
  }

  private async findReplay(idempotencyKey: string, hash: string) {
    const found = await this.db.ledgerTransaction.findUnique({
      where: { idempotencyKey },
      select: { id: true, requestHash: true },
    });
    if (!found) return null;
    if (found.requestHash !== hash) throw new ConflictException('Clé déjà utilisée pour une autre demande');
    return { id: found.id, replayed: true };
  }

  private async accountId(tx: Prisma.TransactionClient, ref: AccountRef): Promise<string> {
    await tx.ledgerAccount.createMany({
      data: [{ ...ref, ownerUserId: ref.kind.startsWith('USER_') ? ref.ownerKey : null }],
      skipDuplicates: true, // ON CONFLICT DO NOTHING : un UPDATE serait refusé par la base
    });
    const row = await tx.ledgerAccount.findUniqueOrThrow({
      where: { kind_ownerKey_currency: ref },
      select: { id: true },
    });
    return row.id;
  }
}
