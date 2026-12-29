ALTER TYPE "LedgerTransactionType" ADD VALUE 'AD_CHARGE';

ALTER TABLE "ad_campaigns"
  ADD COLUMN "headline" VARCHAR(120),
  ADD COLUMN "image_url" VARCHAR(500),
  ADD COLUMN "link_url" VARCHAR(500);

CREATE TABLE "ad_impressions" (
  "id" UUID NOT NULL,
  "campaign_id" UUID NOT NULL,
  "viewer_id" UUID NOT NULL,
  "served_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "viewed_at" TIMESTAMPTZ(6),
  "clicked_at" TIMESTAMPTZ(6),
  CONSTRAINT "ad_impressions_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ad_impressions_viewer_id_served_at_idx" ON "ad_impressions"("viewer_id","served_at");
CREATE INDEX "ad_impressions_campaign_id_viewed_at_idx" ON "ad_impressions"("campaign_id","viewed_at");
ALTER TABLE "ad_impressions" ADD CONSTRAINT "ad_impressions_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "ad_campaigns"("id") ON DELETE RESTRICT ON UPDATE CASCADE;