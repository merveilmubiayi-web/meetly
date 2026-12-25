CREATE TABLE "content_translations" (
  "id" UUID NOT NULL,
  "source_hash" CHAR(64) NOT NULL,
  "source_language" VARCHAR(35),
  "target_language" VARCHAR(35) NOT NULL,
  "source_text" TEXT NOT NULL,
  "translated_text" TEXT NOT NULL,
  "content_type" VARCHAR(20) NOT NULL,
  "content_id" UUID,
  "provider" VARCHAR(20) NOT NULL DEFAULT 'deepl',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "content_translations_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "content_translations_source_hash_target_language_provider_key" ON "content_translations"("source_hash", "target_language", "provider");
CREATE INDEX "content_translations_content_type_content_id_idx" ON "content_translations"("content_type", "content_id");
CREATE INDEX "content_translations_expires_at_idx" ON "content_translations"("expires_at");
