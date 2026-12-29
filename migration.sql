CREATE TYPE "LedgerAccountKind" AS ENUM ('USER_PENDING','USER_AVAILABLE','USER_HELD','USER_PAYOUT_IN_PROGRESS','ADVERTISER_BUDGET','PLATFORM_REVENUE','PAYMENT_CLEARING');
CREATE TYPE "LedgerTransactionType" AS ENUM ('DEPOSIT','REWARD_CREDIT','REWARD_RELEASE','HOLD','HOLD_RELEASE','PAYOUT_REQUEST','PAYOUT_CONFIRM','PAYOUT_FAIL','REVERSAL');

CREATE TABLE "ledger_accounts" (
  "id" UUID NOT NULL,
  "kind" "LedgerAccountKind" NOT NULL,
  "owner_key" VARCHAR(64) NOT NULL,
  "owner_user_id" UUID,
  "currency" CHAR(3) NOT NULL,
  "balance_micros" BIGINT NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ledger_accounts_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "ledger_transactions" (
  "id" UUID NOT NULL,
  "type" "LedgerTransactionType" NOT NULL,
  "idempotency_key" VARCHAR(128) NOT NULL,
  "request_hash" CHAR(64) NOT NULL,
  "entry_count" INTEGER NOT NULL,
  "source" VARCHAR(64) NOT NULL,
  "external_ref" VARCHAR(128),
  "reverses_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ledger_transactions_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "ledger_entries" (
  "id" UUID NOT NULL,
  "transaction_id" UUID NOT NULL,
  "account_id" UUID NOT NULL,
  "amount_micros" BIGINT NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ledger_entries_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ledger_accounts_kind_owner_key_currency_key" ON "ledger_accounts"("kind","owner_key","currency");
CREATE INDEX "ledger_accounts_owner_user_id_idx" ON "ledger_accounts"("owner_user_id");
CREATE UNIQUE INDEX "ledger_transactions_idempotency_key_key" ON "ledger_transactions"("idempotency_key");
CREATE UNIQUE INDEX "ledger_transactions_reverses_id_key" ON "ledger_transactions"("reverses_id");
CREATE INDEX "ledger_transactions_created_at_idx" ON "ledger_transactions"("created_at");
CREATE UNIQUE INDEX "ledger_entries_transaction_id_account_id_key" ON "ledger_entries"("transaction_id","account_id");
CREATE INDEX "ledger_entries_account_id_created_at_idx" ON "ledger_entries"("account_id","created_at");
ALTER TABLE "ledger_accounts" ADD CONSTRAINT "ledger_accounts_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ledger_transactions" ADD CONSTRAINT "ledger_transactions_reverses_id_fkey" FOREIGN KEY ("reverses_id") REFERENCES "ledger_transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_transaction_id_fkey" FOREIGN KEY ("transaction_id") REFERENCES "ledger_transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "ledger_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

alter table ledger_accounts
  add constraint ledger_balance_positive check (kind in ('PLATFORM_REVENUE','PAYMENT_CLEARING') or balance_micros >= 0),
  add constraint ledger_owner check (
    case when kind::text like 'USER\_%' then owner_user_id is not null and owner_key = owner_user_id::text
         else owner_user_id is null end);
alter table ledger_entries add constraint ledger_amount_nonzero check (amount_micros <> 0);

create function ledger_forbid() returns trigger language plpgsql as $$
begin raise exception 'Registre immuable : corriger par une transaction inverse'; end $$;

create trigger ledger_tx_immutable before update or delete on ledger_transactions for each row execute function ledger_forbid();
create trigger ledger_entry_immutable before update or delete on ledger_entries for each row execute function ledger_forbid();
create trigger ledger_account_no_delete before delete on ledger_accounts for each row execute function ledger_forbid();
create trigger ledger_tx_no_truncate before truncate on ledger_transactions execute function ledger_forbid();
create trigger ledger_entry_no_truncate before truncate on ledger_entries execute function ledger_forbid();

-- Le solde ne change que par l'ajout d'une écriture.
create function ledger_apply_entry() returns trigger language plpgsql as $$
begin
  update ledger_accounts set balance_micros = balance_micros + new.amount_micros where id = new.account_id;
  return new;
end $$;
create trigger ledger_apply after insert on ledger_entries for each row execute function ledger_apply_entry();

create function ledger_guard_account() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if new.balance_micros <> 0 then raise exception 'Un compte commence à zéro'; end if;
  elsif pg_trigger_depth() < 2
     or (new.id, new.kind, new.owner_key, new.owner_user_id, new.currency)
        is distinct from (old.id, old.kind, old.owner_key, old.owner_user_id, old.currency) then
    raise exception 'Modification directe d''un compte interdite';
  end if;
  return new;
end $$;
create trigger ledger_account_guard before insert or update on ledger_accounts for each row execute function ledger_guard_account();

-- Vérifié au COMMIT : nombre d'écritures annoncé, somme nulle, une seule devise.
create function ledger_check_balanced() returns trigger language plpgsql as $$
declare tx uuid; expected int; n int; total numeric; currencies int;
begin
  if tg_table_name = 'ledger_entries' then tx := new.transaction_id; else tx := new.id; end if;
  select entry_count into expected from ledger_transactions where id = tx;
  select count(*), coalesce(sum(e.amount_micros),0), count(distinct a.currency)
    into n, total, currencies
    from ledger_entries e join ledger_accounts a on a.id = e.account_id
   where e.transaction_id = tx;
  if n < 2 or n <> expected or total <> 0 or currencies <> 1 then
    raise exception 'Transaction % déséquilibrée', tx;
  end if;
  return null;
end $$;
create constraint trigger ledger_entry_balanced after insert on ledger_entries
  deferrable initially deferred for each row execute function ledger_check_balanced();
create constraint trigger ledger_tx_balanced after insert on ledger_transactions
  deferrable initially deferred for each row execute function ledger_check_balanced();
