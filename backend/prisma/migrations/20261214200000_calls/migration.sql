CREATE TYPE "CallType" AS ENUM ('AUDIO', 'VIDEO');
CREATE TYPE "CallStatus" AS ENUM ('RINGING', 'ACCEPTED', 'REJECTED', 'CANCELLED', 'ENDED', 'MISSED');

CREATE TABLE "calls" (
  "id" UUID NOT NULL,
  "room_name" VARCHAR(80) NOT NULL,
  "type" "CallType" NOT NULL,
  "status" "CallStatus" NOT NULL DEFAULT 'RINGING',
  "started_by_id" UUID NOT NULL,
  "accepted_at" TIMESTAMPTZ(6),
  "ended_at" TIMESTAMPTZ(6),
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "calls_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "calls_room_name_key" ON "calls"("room_name");
CREATE INDEX "calls_status_expires_at_idx" ON "calls"("status", "expires_at");
CREATE INDEX "calls_started_by_id_created_at_idx" ON "calls"("started_by_id", "created_at");
ALTER TABLE "calls" ADD CONSTRAINT "calls_started_by_id_fkey"
  FOREIGN KEY ("started_by_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "call_participants" (
  "call_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "invited_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "joined_at" TIMESTAMPTZ(6),
  "left_at" TIMESTAMPTZ(6),
  "response" VARCHAR(12) NOT NULL DEFAULT 'PENDING',
  CONSTRAINT "call_participants_pkey" PRIMARY KEY ("call_id", "user_id")
);
CREATE INDEX "call_participants_user_id_invited_at_idx" ON "call_participants"("user_id", "invited_at");
ALTER TABLE "call_participants" ADD CONSTRAINT "call_participants_call_id_fkey"
  FOREIGN KEY ("call_id") REFERENCES "calls"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "call_participants" ADD CONSTRAINT "call_participants_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
