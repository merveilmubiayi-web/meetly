CREATE TYPE "CampaignStatus" AS ENUM ('DRAFT','PENDING_REVIEW','APPROVED','ACTIVE','PAUSED','ENDED','REJECTED');

CREATE TABLE "advertisers" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "company_name" VARCHAR(120) NOT NULL,
  "description" VARCHAR(1000),
  "website" VARCHAR(300),
  "verified" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "advertisers_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "ad_campaigns" (
  "id" UUID NOT NULL,
  "advertiser_id" UUID NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "budget_micros" BIGINT NOT NULL,
  "currency" CHAR(3) NOT NULL,
  "status" "CampaignStatus" NOT NULL DEFAULT 'DRAFT',
  "starts_at" TIMESTAMPTZ(6) NOT NULL,
  "ends_at" TIMESTAMPTZ(6) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ad_campaigns_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ad_campaigns_budget_positive" CHECK ("budget_micros" > 0),
  CONSTRAINT "ad_campaigns_period" CHECK ("ends_at" > "starts_at")
);
CREATE UNIQUE INDEX "advertisers_user_id_key" ON "advertisers"("user_id");
CREATE INDEX "ad_campaigns_advertiser_id_created_at_idx" ON "ad_campaigns"("advertiser_id","created_at");
CREATE INDEX "ad_campaigns_status_starts_at_idx" ON "ad_campaigns"("status","starts_at");
ALTER TABLE "advertisers" ADD CONSTRAINT "advertisers_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ad_campaigns" ADD CONSTRAINT "ad_campaigns_advertiser_id_fkey" FOREIGN KEY ("advertiser_id") REFERENCES "advertisers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;