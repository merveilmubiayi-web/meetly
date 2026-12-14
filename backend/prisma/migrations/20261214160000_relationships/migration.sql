-- Social relationships: follow state and directional blocks.
CREATE TYPE "FollowStatus" AS ENUM ('PENDING', 'ACCEPTED');

CREATE TABLE "follows" (
  "follower_id" UUID NOT NULL,
  "following_id" UUID NOT NULL,
  "status" "FollowStatus" NOT NULL DEFAULT 'ACCEPTED',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "follows_pkey" PRIMARY KEY ("follower_id", "following_id"),
  CONSTRAINT "follows_not_self_check" CHECK ("follower_id" <> "following_id"),
  CONSTRAINT "follows_follower_id_fkey" FOREIGN KEY ("follower_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "follows_following_id_fkey" FOREIGN KEY ("following_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "follows_following_id_status_created_at_idx" ON "follows"("following_id", "status", "created_at");
CREATE INDEX "follows_follower_id_status_created_at_idx" ON "follows"("follower_id", "status", "created_at");

CREATE TABLE "user_blocks" (
  "blocker_id" UUID NOT NULL,
  "blocked_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "user_blocks_pkey" PRIMARY KEY ("blocker_id", "blocked_id"),
  CONSTRAINT "user_blocks_not_self_check" CHECK ("blocker_id" <> "blocked_id"),
  CONSTRAINT "user_blocks_blocker_id_fkey" FOREIGN KEY ("blocker_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "user_blocks_blocked_id_fkey" FOREIGN KEY ("blocked_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "user_blocks_blocked_id_idx" ON "user_blocks"("blocked_id");
