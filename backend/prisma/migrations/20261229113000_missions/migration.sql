CREATE TYPE "MissionKind" AS ENUM ('QUIZ','CREATIVE');
CREATE TYPE "ParticipationStatus" AS ENUM ('PENDING','APPROVED','REJECTED');

CREATE TABLE "missions" (
  "id" UUID NOT NULL,
  "advertiser_id" UUID NOT NULL,
  "kind" "MissionKind" NOT NULL,
  "title" VARCHAR(120) NOT NULL,
  "description" VARCHAR(1000) NOT NULL,
  "choices" TEXT[],
  "correct_index" INTEGER,
  "reward_micros" BIGINT NOT NULL CHECK ("reward_micros" > 0),
  "fee_micros" BIGINT NOT NULL CHECK ("fee_micros" >= 0),
  "max_participants" INTEGER NOT NULL CHECK ("max_participants" > 0),
  "status" "CampaignStatus" NOT NULL DEFAULT 'DRAFT',
  "ends_at" TIMESTAMPTZ(6) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "missions_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "mission_participations" (
  "id" UUID NOT NULL,
  "mission_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "status" "ParticipationStatus" NOT NULL DEFAULT 'PENDING',
  "proof_url" VARCHAR(500),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "mission_participations_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "missions_status_ends_at_idx" ON "missions"("status","ends_at");
CREATE UNIQUE INDEX "mission_participations_mission_id_user_id_key" ON "mission_participations"("mission_id","user_id");
ALTER TABLE "missions" ADD CONSTRAINT "missions_advertiser_id_fkey" FOREIGN KEY ("advertiser_id") REFERENCES "advertisers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "mission_participations" ADD CONSTRAINT "mission_participations_mission_id_fkey" FOREIGN KEY ("mission_id") REFERENCES "missions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;