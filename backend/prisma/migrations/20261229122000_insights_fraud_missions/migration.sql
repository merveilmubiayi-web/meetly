ALTER TYPE "MissionKind" ADD VALUE 'VISIT';
ALTER TYPE "MissionKind" ADD VALUE 'SURVEY';
ALTER TABLE "missions" ADD COLUMN "link_url" VARCHAR(500);
ALTER TABLE "mission_participations" ADD COLUMN "answer_index" INTEGER;
CREATE TABLE "fraud_alerts" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "reason" VARCHAR(40) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "fraud_alerts_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "fraud_alerts_user_id_created_at_idx" ON "fraud_alerts"("user_id","created_at");
