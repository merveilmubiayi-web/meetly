ALTER TYPE "LedgerAccountKind" ADD VALUE 'USER_CREDITS';
ALTER TYPE "LedgerTransactionType" ADD VALUE 'PURCHASE';
CREATE TYPE "PaymentPurpose" AS ENUM ('CREDITS','AD_BUDGET','PAYOUT');
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING','SUCCEEDED','FAILED');

CREATE TABLE "payments" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "client_key" VARCHAR(64) NOT NULL,
  "purpose" "PaymentPurpose" NOT NULL,
  "amount_micros" BIGINT NOT NULL CHECK ("amount_micros" > 0),
  "phone" VARCHAR(20) NOT NULL,
  "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
  "provider_ref" VARCHAR(128),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "payments_user_id_client_key_key" ON "payments"("user_id","client_key");
CREATE INDEX "payments_status_created_at_idx" ON "payments"("status","created_at");

CREATE TABLE "purchases" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "kind" VARCHAR(16) NOT NULL,
  "target_id" VARCHAR(64) NOT NULL,
  "amount_micros" BIGINT NOT NULL CHECK ("amount_micros" > 0),
  "status" VARCHAR(16) NOT NULL,
  "expires_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "purchases_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "purchases_user_id_kind_expires_at_idx" ON "purchases"("user_id","kind","expires_at");
CREATE INDEX "purchases_kind_status_idx" ON "purchases"("kind","status");
