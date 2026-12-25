CREATE TABLE public.live_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  call_session_id UUID NOT NULL REFERENCES public.call_sessions(id) ON DELETE CASCADE,
  author_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);

CREATE INDEX live_comments_session_created_idx
  ON public.live_comments (call_session_id, created_at DESC)
  WHERE deleted_at IS NULL;

ALTER TABLE public.live_comments ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.live_comments TO authenticated;

CREATE POLICY live_comments_select_active_session
  ON public.live_comments
  FOR SELECT
  TO authenticated
  USING (
    deleted_at IS NULL
    AND EXISTS (
      SELECT 1
      FROM public.call_sessions cs
      WHERE cs.id = live_comments.call_session_id
        AND cs.call_type = 'live'
        AND cs.status = 'started'
        AND cs.expires_at > now()
        AND NOT private.is_blocked_between(cs.initiated_by)
        AND NOT private.is_blocked_between(live_comments.author_id)
    )
  );

CREATE POLICY live_comments_insert_active_session
  ON public.live_comments
  FOR INSERT
  TO authenticated
  WITH CHECK (
    author_id = (SELECT auth.uid())
    AND deleted_at IS NULL
    AND char_length(body) BETWEEN 1 AND 500
    AND EXISTS (
      SELECT 1
      FROM public.call_sessions cs
      WHERE cs.id = live_comments.call_session_id
        AND cs.call_type = 'live'
        AND cs.status = 'started'
        AND cs.expires_at > now()
        AND NOT private.is_blocked_between(cs.initiated_by)
    )
  );

CREATE POLICY live_comments_delete_own
  ON public.live_comments
  FOR DELETE
  TO authenticated
  USING (author_id = (SELECT auth.uid()));

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.live_comments;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
