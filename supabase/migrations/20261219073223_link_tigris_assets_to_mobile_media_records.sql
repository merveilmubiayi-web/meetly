ALTER TABLE public.stories ADD COLUMN IF NOT EXISTS media_asset_id uuid;
ALTER TABLE public.post_media ADD COLUMN IF NOT EXISTS media_asset_id uuid;
ALTER TABLE public.message_attachments ADD COLUMN IF NOT EXISTS media_asset_id uuid;

CREATE INDEX IF NOT EXISTS stories_media_asset_id_idx
  ON public.stories (media_asset_id)
  WHERE media_asset_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS post_media_media_asset_id_idx
  ON public.post_media (media_asset_id)
  WHERE media_asset_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS message_attachments_media_asset_id_idx
  ON public.message_attachments (media_asset_id)
  WHERE media_asset_id IS NOT NULL;
