import { randomUUID } from 'node:crypto';
import { DatabaseService } from '../database/database.service';
import { PostRequest } from './ledger.rules';
import { LedgerService } from './ledger.service';

// Écrit des lignes non effaçables : uniquement sur une base jetable (CI locale ou base de test).
const testUrl = process.env.LEDGER_TEST_DATABASE_URL
  ?? (process.env.CI && /@(127\.0\.0\.1|localhost)[:/]/.test(process.env.DATABASE_URL ?? '')
    ? process.env.DATABASE_URL : undefined);
const suite = testUrl ? describe : describe.skip;

suite('registre sur PostgreSQL', () => {
  let db: DatabaseService;
  let ledger: LedgerService;
  let userId: string;
  const available = () => ({ kind: 'USER_AVAILABLE' as const, ownerKey: userId, currency: 'USD' });
  const payout = () => ({ kind: 'USER_PAYOUT_IN_PROGRESS' as const, ownerKey: userId, currency: 'USD' });
  const clearing = { kind: 'PAYMENT_CLEARING' as const, ownerKey: 'platform', currency: 'USD' };

  const fund = (key: string): PostRequest => ({
    idempotencyKey: key, type: 'DEPOSIT', source: 'test',
    legs: [{ account: clearing, amountMicros: -1000n }, { account: available(), amountMicros: 1000n }],
  });
  const withdraw = (key: string): PostRequest => ({
    idempotencyKey: key, type: 'PAYOUT_REQUEST', source: 'test',
    legs: [{ account: available(), amountMicros: -800n }, { account: payout(), amountMicros: 800n }],
  });

  beforeAll(async () => {
    process.env.DATABASE_URL = testUrl;
    db = new DatabaseService();
    ledger = new LedgerService(db);
    const user = await db.user.create({
      data: { email: `${randomUUID()}@ledger.test`, passwordHash: 'x', displayName: 'Test registre' },
    });
    userId = user.id;
  });
  afterAll(async () => { await db.$disconnect(); });

  it('ne crédite qu’une fois deux demandes simultanées identiques', async () => {
    const key = randomUUID();
    const [a, b] = await Promise.all([ledger.post(fund(key)), ledger.post(fund(key))]);
    expect(a.id).toBe(b.id);
    expect(await ledger.balance(available())).toBe(1000n);
  });

  it('n’autorise qu’un des deux retraits simultanés', async () => {
    const results = await Promise.allSettled([
      ledger.post(withdraw(randomUUID())), ledger.post(withdraw(randomUUID())),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await ledger.balance(available())).toBe(200n);
    expect(await ledger.balance(payout())).toBe(800n);
  });

  it('corrige par une seule opération inverse', async () => {
    const { id } = await ledger.post(fund(randomUUID()));
    await ledger.reverse(id, randomUUID(), 'test');
    expect(await ledger.balance(available())).toBe(200n);
    await expect(ledger.reverse(id, randomUUID(), 'test')).rejects.toThrow();
  });
});
