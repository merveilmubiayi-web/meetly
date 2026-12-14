-- S2.4 hashtag indexing and 24-hour stories.
CREATE TABLE "hashtags" (
  "id" UUID NOT NULL,
  "name" VARCHAR(64) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "hashtags_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "hashtags_name_key" ON "hashtags"("name");

CREATE TABLE "post_hashtags" (
  "post_id" UUID NOT NULL,
  "hashtag_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "post_hashtags_pkey" PRIMARY KEY ("post_id", "hashtag_id"),
  CONSTRAINT "post_hashtags_post_id_fkey" FOREIGN KEY ("post_id") REFERENCES "posts"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "post_hashtags_hashtag_id_fkey" FOREIGN KEY ("hashtag_id") REFERENCES "hashtags"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "post_hashtags_hashtag_id_created_at_idx" ON "post_hashtags"("hashtag_id", "created_at");

CREATE TABLE "stories" (
  "id" UUID NOT NULL,
  "author_id" UUID NOT NULL,
  "media_url" VARCHAR(2048) NOT NULL,
  "media_type" VARCHAR(10) NOT NULL,
  "caption" VARCHAR(300) NOT NULL DEFAULT '',
  "visibility" "PostVisibility" NOT NULL DEFAULT 'PUBLIC',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "stories_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "stories_media_type_check" CHECK ("media_type" IN ('image', 'video')),
  CONSTRAINT "stories_expires_after_creation_check" CHECK ("expires_at" > "created_at"),
  CONSTRAINT "stories_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "stories_expires_at_idx" ON "stories"("expires_at");
CREATE INDEX "stories_author_id_created_at_idx" ON "stories"("author_id", "created_at");

CREATE TABLE "story_views" (
  "story_id" UUID NOT NULL,
  "viewer_id" UUID NOT NULL,
  "viewed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "story_views_pkey" PRIMARY KEY ("story_id", "viewer_id"),
  CONSTRAINT "story_views_story_id_fkey" FOREIGN KEY ("story_id") REFERENCES "stories"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "story_views_viewer_id_fkey" FOREIGN KEY ("viewer_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "story_views_viewer_id_viewed_at_idx" ON "story_views"("viewer_id", "viewed_at");
