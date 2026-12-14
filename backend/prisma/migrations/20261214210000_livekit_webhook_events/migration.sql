CREATE TABLE "livekit_webhook_events" (
  "id" UUID NOT NULL,
  "event_id" VARCHAR(128) NOT NULL,
  "event" VARCHAR(64) NOT NULL,
  "room_name" VARCHAR(80),
  "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "processed_at" TIMESTAMPTZ(6),
  CONSTRAINT "livekit_webhook_events_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "livekit_webhook_events_event_id_key"
  ON "livekit_webhook_events"("event_id");
CREATE INDEX "livekit_webhook_events_room_name_received_at_idx"
  ON "livekit_webhook_events"("room_name", "received_at");
