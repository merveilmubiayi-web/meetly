ALTER TABLE "ad_campaigns"
  ADD COLUMN "rewarded" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "video_url" VARCHAR(500),
  ADD COLUMN "duration_seconds" INTEGER;

CREATE TABLE "reward_sessions" (
  "id" UUID NOT NULL,
  "campaign_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "reward_micros" BIGINT NOT NULL,
  "price_micros" BIGINT NOT NULL,
  "started_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completed_at" TIMESTAMPTZ(6),
  CONSTRAINT "reward_sessions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "reward_sessions_campaign_id_user_id_key" ON "reward_sessions"("campaign_id","user_id");
CREATE INDEX "reward_sessions_user_id_started_at_idx" ON "reward_sessions"("user_id","started_at");
ALTER TABLE "reward_sessions" ADD CONSTRAINT "reward_sessions_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "ad_campaigns"("id") ON DELETE RESTRICT ON UPDATE CASCADE;