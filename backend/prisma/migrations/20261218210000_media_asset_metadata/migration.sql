CREATE TYPE "MediaAssetStatus" AS ENUM ('PENDING', 'READY', 'REJECTED');

CREATE TABLE "media_assets" (
  "id" UUID NOT NULL,
  "owner_id" UUID NOT NULL,
  "storage_key" VARCHAR(512) NOT NULL,
  "original_name" VARCHAR(255) NOT NULL,
  "mime_type" VARCHAR(120) NOT NULL,
  "size_bytes" BIGINT NOT NULL,
  "status" "MediaAssetStatus" NOT NULL DEFAULT 'PENDING',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "confirmed_at" TIMESTAMPTZ(6),
  CONSTRAINT "media_assets_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "media_assets_storage_key_key" ON "media_assets"("storage_key");
CREATE INDEX "media_assets_owner_id_status_created_at_idx" ON "media_assets"("owner_id", "status", "created_at");

ALTER TABLE "post_media" ADD COLUMN "media_asset_id" UUID;
ALTER TABLE "stories" ADD COLUMN "media_asset_id" UUID;
ALTER TABLE "message_attachments" ADD COLUMN "media_asset_id" UUID;

CREATE UNIQUE INDEX "post_media_media_asset_id_key" ON "post_media"("media_asset_id");
CREATE UNIQUE INDEX "stories_media_asset_id_key" ON "stories"("media_asset_id");
CREATE UNIQUE INDEX "message_attachments_media_asset_id_key" ON "message_attachments"("media_asset_id");

ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_owner_id_fkey"
  FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "post_media" ADD CONSTRAINT "post_media_media_asset_id_fkey"
  FOREIGN KEY ("media_asset_id") REFERENCES "media_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "stories" ADD CONSTRAINT "stories_media_asset_id_fkey"
  FOREIGN KEY ("media_asset_id") REFERENCES "media_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "message_attachments" ADD CONSTRAINT "message_attachments_media_asset_id_fkey"
  FOREIGN KEY ("media_asset_id") REFERENCES "media_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;
