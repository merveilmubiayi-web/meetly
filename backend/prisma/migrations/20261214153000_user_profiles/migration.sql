-- Extend identity records with the public/private profile fields.
ALTER TABLE "users"
  ADD COLUMN "username" VARCHAR(30),
  ADD COLUMN "phone_number" VARCHAR(30),
  ADD COLUMN "avatar_url" VARCHAR(2048),
  ADD COLUMN "cover_url" VARCHAR(2048),
  ADD COLUMN "bio" VARCHAR(500) NOT NULL DEFAULT '',
  ADD COLUMN "region" VARCHAR(120),
  ADD COLUMN "is_public" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "is_verified" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "language" VARCHAR(10) NOT NULL DEFAULT 'fr',
  ADD COLUMN "last_seen" TIMESTAMPTZ(6);

CREATE UNIQUE INDEX "users_username_key" ON "users"("username");
