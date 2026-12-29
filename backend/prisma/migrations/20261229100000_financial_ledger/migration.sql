-- Meetly double-entry ledger: create the complete schema before installing guards.
-- Monetary values are integer micro-units. No production data is modified by this migration.

CREATE TYPE "LedgerAccountKind" AS ENUM (
  'USER_PENDING',
  'USER_AVAILABLE',
  'USER_HELD',
  'USER_PAYOUT_IN_PROGRESS',
  'ADVERTISER_BUDGET',
  'PLATFORM_REVENUE',
  'PAYMENT_CLEARING'
);

CREATE TYPE "LedgerTransactionType" AS ENUM (
  'DEPOSIT',
  'REWARD_CREDIT',
  'REWARD_RELEASE',
  'HOLD',
  'HOLD_RELEASE',
  'PAYOUT_REQUEST',
  'PAYOUT_CONFIRM',
  'PAYOUT_FAIL',
  'REVERSAL'
);

CREATE TABLE "ledger_accounts" (
  "id" UUID NOT NULL,
  "kind" "LedgerAccountKind" NOT NULL,
  "owner_key" VARCHAR(64) NOT NULL,
  "owner_user_id" UUID,
  "currency" CHAR(3) NOT NULL,
  "balance_micros" BIGINT NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ledger_accounts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ledger_accounts_kind_owner_key_currency_key" UNIQUE ("kind", "owner_key", "currency"),
  CONSTRAINT "ledger_accounts_owner_user_id_fkey"
    FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ledger_accounts_currency_format" CHECK ("currency" ~ '^[A-Z]{3}$'),
  CONSTRAINT "ledger_balance_positive"
    CHECK ("kind" IN ('PLATFORM_REVENUE', 'PAYMENT_CLEARING') OR "balance_micros" >= 0),
  CONSTRAINT "ledger_owner"
    CHECK (
      CASE
        WHEN "kind"::text LIKE 'USER\_%' ESCAPE '\'
          THEN "owner_user_id" IS NOT NULL AND "owner_key" = "owner_user_id"::text
        ELSE "owner_user_id" IS NULL
      END
    )
);

CREATE INDEX "ledger_accounts_owner_user_id_idx" ON "ledger_accounts"("owner_user_id");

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
  CONSTRAINT "ledger_transactions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ledger_transactions_idempotency_key_key" UNIQUE ("idempotency_key"),
  CONSTRAINT "ledger_transactions_reverses_id_key" UNIQUE ("reverses_id"),
  CONSTRAINT "ledger_transactions_reverses_id_fkey"
    FOREIGN KEY ("reverses_id") REFERENCES "ledger_transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ledger_transactions_entry_count_check" CHECK ("entry_count" >= 2),
  CONSTRAINT "ledger_transactions_source_check" CHECK (length(trim("source")) > 0)
);

CREATE INDEX "ledger_transactions_created_at_idx" ON "ledger_transactions"("created_at");

CREATE TABLE "ledger_entries" (
  "id" UUID NOT NULL,
  "transaction_id" UUID NOT NULL,
  "account_id" UUID NOT NULL,
  "amount_micros" BIGINT NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ledger_entries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ledger_entries_transaction_id_account_id_key" UNIQUE ("transaction_id", "account_id"),
  CONSTRAINT "ledger_entries_transaction_id_fkey"
    FOREIGN KEY ("transaction_id") REFERENCES "ledger_transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ledger_entries_account_id_fkey"
    FOREIGN KEY ("account_id") REFERENCES "ledger_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ledger_amount_nonzero" CHECK ("amount_micros" <> 0)
);

CREATE INDEX "ledger_entries_account_id_created_at_idx" ON "ledger_entries"("account_id", "created_at");

-- Immutable audit trail: corrections must be represented by reversing transactions.
CREATE FUNCTION "ledger_forbid"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Ledger is immutable; correct it with a reversing transaction';
END;
$$;

CREATE TRIGGER "ledger_tx_immutable"
  BEFORE UPDATE OR DELETE ON "ledger_transactions"
  FOR EACH ROW EXECUTE FUNCTION "ledger_forbid"();

CREATE TRIGGER "ledger_entry_immutable"
  BEFORE UPDATE OR DELETE ON "ledger_entries"
  FOR EACH ROW EXECUTE FUNCTION "ledger_forbid"();

CREATE TRIGGER "ledger_account_no_delete"
  BEFORE DELETE ON "ledger_accounts"
  FOR EACH ROW EXECUTE FUNCTION "ledger_forbid"();

CREATE TRIGGER "ledger_tx_no_truncate"
  BEFORE TRUNCATE ON "ledger_transactions"
  FOR EACH STATEMENT EXECUTE FUNCTION "ledger_forbid"();

CREATE TRIGGER "ledger_entry_no_truncate"
  BEFORE TRUNCATE ON "ledger_entries"
  FOR EACH STATEMENT EXECUTE FUNCTION "ledger_forbid"();

-- Account balances are derived only from ledger entries.
CREATE FUNCTION "ledger_apply_entry"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE "ledger_accounts"
     SET "balance_micros" = "balance_micros" + NEW."amount_micros"
   WHERE "id" = NEW."account_id";
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ledger account % does not exist', NEW."account_id";
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "ledger_apply"
  AFTER INSERT ON "ledger_entries"
  FOR EACH ROW EXECUTE FUNCTION "ledger_apply_entry"();

-- Prevent direct balance changes and account identity edits.
CREATE FUNCTION "ledger_guard_account"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."balance_micros" <> 0 THEN
      RAISE EXCEPTION 'A ledger account must start at zero';
    END IF;
  ELSIF pg_trigger_depth() < 2
     OR (NEW."id", NEW."kind", NEW."owner_key", NEW."owner_user_id", NEW."currency")
        IS DISTINCT FROM
        (OLD."id", OLD."kind", OLD."owner_key", OLD."owner_user_id", OLD."currency") THEN
    RAISE EXCEPTION 'Direct ledger account modification is forbidden';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "ledger_account_guard"
  BEFORE INSERT OR UPDATE ON "ledger_accounts"
  FOR EACH ROW EXECUTE FUNCTION "ledger_guard_account"();

-- Validate each transaction at COMMIT: exact entry count, at least two entries,
-- zero-sum amounts and one currency across all accounts.
CREATE FUNCTION "ledger_check_balanced"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  tx UUID;
  expected INTEGER;
  actual_count INTEGER;
  total_amount NUMERIC;
  currency_count INTEGER;
BEGIN
  IF TG_TABLE_NAME = 'ledger_entries' THEN
    tx := NEW."transaction_id";
  ELSE
    tx := NEW."id";
  END IF;

  SELECT "entry_count" INTO expected
    FROM "ledger_transactions"
   WHERE "id" = tx;

  SELECT COUNT(*), COALESCE(SUM(e."amount_micros"), 0), COUNT(DISTINCT a."currency")
    INTO actual_count, total_amount, currency_count
    FROM "ledger_entries" e
    JOIN "ledger_accounts" a ON a."id" = e."account_id"
   WHERE e."transaction_id" = tx;

  IF expected IS NULL
     OR actual_count < 2
     OR actual_count <> expected
     OR total_amount <> 0
     OR currency_count <> 1 THEN
    RAISE EXCEPTION 'Ledger transaction % is not balanced', tx;
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER "ledger_entry_balanced"
  AFTER INSERT ON "ledger_entries"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION "ledger_check_balanced"();

CREATE CONSTRAINT TRIGGER "ledger_tx_balanced"
  AFTER INSERT ON "ledger_transactions"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION "ledger_check_balanced"();
