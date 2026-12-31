ALTER TABLE "ad_impressions"
  ADD COLUMN "creator_id" UUID,
  ADD COLUMN "creator_micros" BIGINT NOT NULL DEFAULT 0;
CREATE INDEX "ad_impressions_creator_id_viewed_at_idx" ON "ad_impressions"("creator_id","viewed_at");
