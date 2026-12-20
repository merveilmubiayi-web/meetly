-- Persist the last time a member was active so private chats can show
-- relative last-seen information after the other device disconnects.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS last_seen timestamptz;

COMMENT ON COLUMN public.profiles.last_seen IS
  'Last known active timestamp used by Meetly presence display.';
