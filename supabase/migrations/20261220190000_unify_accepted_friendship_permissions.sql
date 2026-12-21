-- Align social lists, counters and messaging with accepted reciprocal follows.
-- SECURITY DEFINER is limited to the authenticated caller's own relationship
-- lookup; auth.uid() is always derived from the verified JWT, never an argument.

CREATE OR REPLACE FUNCTION public.get_relationship_state(p_other_user uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
SET row_security = off
AS $$
DECLARE
  v_me uuid := auth.uid();
  v_blocked boolean;
  v_outgoing_pending boolean;
  v_incoming_pending boolean;
  v_is_friend boolean;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_other_user IS NULL OR p_other_user = v_me THEN
    RAISE EXCEPTION 'Invalid relationship target' USING ERRCODE = '22023';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.blocked_users b
    WHERE (b.blocker_id = v_me AND b.blocked_id = p_other_user)
       OR (b.blocker_id = p_other_user AND b.blocked_id = v_me)
  ) INTO v_blocked;

  IF v_blocked THEN
    RETURN jsonb_build_object(
      'is_friend', false,
      'outgoing_pending', false,
      'incoming_pending', false
    );
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.follows f
    WHERE f.follower_id = v_me
      AND f.following_id = p_other_user
      AND f.status = 'ACCEPTED'
  ) AND EXISTS (
    SELECT 1 FROM public.follows f
    WHERE f.follower_id = p_other_user
      AND f.following_id = v_me
      AND f.status = 'ACCEPTED'
  ) INTO v_is_friend;

  SELECT EXISTS (
    SELECT 1 FROM public.follows f
    WHERE f.follower_id = v_me
      AND f.following_id = p_other_user
      AND f.status = 'PENDING'
  ) INTO v_outgoing_pending;

  SELECT EXISTS (
    SELECT 1 FROM public.follows f
    WHERE f.follower_id = p_other_user
      AND f.following_id = v_me
      AND f.status = 'PENDING'
  ) INTO v_incoming_pending;

  RETURN jsonb_build_object(
    'is_friend', v_is_friend,
    'outgoing_pending', v_outgoing_pending,
    'incoming_pending', v_incoming_pending
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_relationship_state(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_relationship_state(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_social_list(
  p_tab text DEFAULT 'friends',
  p_search text DEFAULT NULL,
  p_limit integer DEFAULT 20,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  id uuid,
  username text,
  name text,
  avatar_url text,
  bio text,
  is_verified boolean,
  i_follow boolean,
  follows_me boolean,
  is_friend boolean,
  mutual_count integer,
  relation_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, public, auth
AS $$
  WITH params AS (
    SELECT
      auth.uid() AS uid,
      coalesce(p_tab, 'friends') AS tab,
      CASE
        WHEN nullif(btrim(p_search), '') IS NULL THEN NULL
        ELSE '%' || replace(replace(replace(btrim(p_search), '\\', '\\\\'), '%', '\\%'), '_', '\\_') || '%'
      END AS pattern
  ),
  my_following AS (
    SELECT f.following_id AS uid, f.created_at
    FROM public.follows f, params pr
    WHERE f.follower_id = pr.uid
      AND f.status = 'ACCEPTED'
  ),
  my_followers AS (
    SELECT f.follower_id AS uid, f.created_at
    FROM public.follows f, params pr
    WHERE f.following_id = pr.uid
      AND f.status = 'ACCEPTED'
  ),
  mutuals AS (
    SELECT f2.following_id AS uid, count(*)::int AS n
    FROM params pr
    JOIN my_following x ON pr.tab = 'suggestions'
    JOIN public.follows f2
      ON f2.follower_id = x.uid
     AND f2.status = 'ACCEPTED'
    GROUP BY f2.following_id
  ),
  res AS (
    SELECT
      p.id, p.username, p.name, p.avatar_url, p.bio, p.is_verified,
      (mf.uid IS NOT NULL) AS i_follow,
      (mr.uid IS NOT NULL) AS follows_me,
      (mf.uid IS NOT NULL AND mr.uid IS NOT NULL) AS is_friend,
      coalesce(mu.n, 0) AS mutual_count,
      coalesce(greatest(mf.created_at, mr.created_at), mf.created_at, mr.created_at, p.created_at) AS relation_at
    FROM params pr
    JOIN public.profiles p ON p.id <> pr.uid
    LEFT JOIN my_following mf ON mf.uid = p.id
    LEFT JOIN my_followers mr ON mr.uid = p.id
    LEFT JOIN mutuals mu ON mu.uid = p.id
    WHERE
      CASE pr.tab
        WHEN 'friends' THEN mf.uid IS NOT NULL AND mr.uid IS NOT NULL
        WHEN 'followers' THEN mr.uid IS NOT NULL
        WHEN 'following' THEN mf.uid IS NOT NULL
        WHEN 'suggestions' THEN
          NOT EXISTS (
            SELECT 1 FROM public.follows f
            WHERE f.follower_id = pr.uid AND f.following_id = p.id
          )
          AND NOT EXISTS (
            SELECT 1 FROM public.blocked_users b
            WHERE (b.blocker_id = pr.uid AND b.blocked_id = p.id)
               OR (b.blocker_id = p.id AND b.blocked_id = pr.uid)
          )
        ELSE false
      END
      AND (pr.pattern IS NULL OR p.username ILIKE pr.pattern OR p.name ILIKE pr.pattern)
  )
  SELECT r.id, r.username, r.name, r.avatar_url, r.bio, r.is_verified,
         r.i_follow, r.follows_me, r.is_friend, r.mutual_count, r.relation_at
  FROM res r
  ORDER BY r.mutual_count DESC, r.relation_at DESC, r.id
  LIMIT greatest(1, least(coalesce(p_limit, 20), 100))
  OFFSET greatest(0, coalesce(p_offset, 0));
$$;

REVOKE ALL ON FUNCTION public.get_social_list(text, text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_social_list(text, text, integer, integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_my_social_counts()
RETURNS TABLE (friends integer, followers integer, following integer)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, public, auth
AS $$
  SELECT
    (
      SELECT count(*)::int
      FROM public.follows a
      JOIN public.follows b
        ON b.follower_id = a.following_id
       AND b.following_id = a.follower_id
       AND b.status = 'ACCEPTED'
      WHERE a.follower_id = auth.uid()
        AND a.status = 'ACCEPTED'
    ),
    (SELECT count(*)::int FROM public.follows WHERE following_id = auth.uid() AND status = 'ACCEPTED'),
    (SELECT count(*)::int FROM public.follows WHERE follower_id = auth.uid() AND status = 'ACCEPTED');
$$;

REVOKE ALL ON FUNCTION public.get_my_social_counts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_social_counts() TO authenticated;


-- Make request acceptance self-contained: do not depend on a second private
-- helper whose presence/EXECUTE grants may differ between environments.
CREATE OR REPLACE FUNCTION private.accept_follow_request_impl(p_requester_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
SET row_security = off
AS $$
DECLARE
  v_me uuid := auth.uid();
  v_status text;
  v_blocked boolean;
BEGIN
  IF v_me IS NULL OR p_requester_id IS NULL OR p_requester_id = v_me THEN
    RAISE EXCEPTION 'Invalid follow request' USING ERRCODE = '22023';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.blocked_users b
    WHERE (b.blocker_id = v_me AND b.blocked_id = p_requester_id)
       OR (b.blocker_id = p_requester_id AND b.blocked_id = v_me)
  ) INTO v_blocked;

  IF v_blocked THEN
    RAISE EXCEPTION 'Blocked users cannot become friends' USING ERRCODE = '42501';
  END IF;

  SELECT f.status::text INTO v_status
  FROM public.follows f
  WHERE f.follower_id = p_requester_id
    AND f.following_id = v_me
  FOR UPDATE;

  IF v_status IS DISTINCT FROM 'PENDING' THEN
    RAISE EXCEPTION 'Pending follow request not found' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.follows
  SET status = 'ACCEPTED'
  WHERE follower_id = p_requester_id
    AND following_id = v_me;

  INSERT INTO public.follows (follower_id, following_id, status)
  VALUES (v_me, p_requester_id, 'ACCEPTED')
  ON CONFLICT (follower_id, following_id)
  DO UPDATE SET status = 'ACCEPTED';

  RETURN jsonb_build_object('accepted', true, 'is_friend', true);
END;
$$;

REVOKE ALL ON FUNCTION private.accept_follow_request_impl(uuid) FROM anon, PUBLIC;
GRANT USAGE ON SCHEMA private TO authenticated;
GRANT EXECUTE ON FUNCTION private.accept_follow_request_impl(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.accept_follow_request(p_requester_id uuid)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = pg_catalog, public, auth
AS $$
  SELECT private.accept_follow_request_impl(p_requester_id);
$$;

REVOKE ALL ON FUNCTION public.accept_follow_request(uuid) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.accept_follow_request(uuid) TO authenticated;
