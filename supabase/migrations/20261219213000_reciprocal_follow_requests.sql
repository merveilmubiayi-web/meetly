-- Meetly relationship workflow: requests are always explicit, acceptance is reciprocal.
-- Read-only relationship lookup runs as the caller and is constrained by follows RLS.
CREATE OR REPLACE FUNCTION public.get_relationship_state(p_other_user uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, public, auth
AS $$
  SELECT jsonb_build_object(
    'is_friend', (
      EXISTS (SELECT 1 FROM public.follows f WHERE f.follower_id = auth.uid() AND f.following_id = p_other_user AND f.status = 'ACCEPTED')
      AND EXISTS (SELECT 1 FROM public.follows f WHERE f.follower_id = p_other_user AND f.following_id = auth.uid() AND f.status = 'ACCEPTED')
    ),
    'outgoing_pending', EXISTS (
      SELECT 1 FROM public.follows f WHERE f.follower_id = auth.uid() AND f.following_id = p_other_user AND f.status = 'PENDING'
    ),
    'incoming_pending', EXISTS (
      SELECT 1 FROM public.follows f WHERE f.follower_id = p_other_user AND f.following_id = auth.uid() AND f.status = 'PENDING'
    )
  );
$$;

-- The privileged implementation is kept in the non-exposed private schema.
-- It validates auth.uid() itself; the public REST wrapper below is SECURITY INVOKER.
CREATE OR REPLACE FUNCTION private.accept_follow_request_impl(p_requester_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
SET row_security = off
AS $$
DECLARE
  v_status text;
BEGIN
  IF auth.uid() IS NULL OR p_requester_id IS NULL OR p_requester_id = auth.uid() THEN
    RAISE EXCEPTION 'Invalid follow request' USING ERRCODE = '22023';
  END IF;
  IF private.is_blocked_between(p_requester_id) THEN
    RAISE EXCEPTION 'Blocked users cannot become friends' USING ERRCODE = '42501';
  END IF;

  SELECT f.status::text INTO v_status
  FROM public.follows f
  WHERE f.follower_id = p_requester_id AND f.following_id = auth.uid()
  FOR UPDATE;

  IF v_status IS NULL THEN
    RAISE EXCEPTION 'Follow request not found' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.follows
  SET status = 'ACCEPTED'
  WHERE follower_id = p_requester_id AND following_id = auth.uid();

  INSERT INTO public.follows (follower_id, following_id, status)
  VALUES (auth.uid(), p_requester_id, 'ACCEPTED')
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

REVOKE ALL ON FUNCTION public.get_relationship_state(uuid) FROM anon, PUBLIC;
REVOKE ALL ON FUNCTION public.accept_follow_request(uuid) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_relationship_state(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.accept_follow_request(uuid) TO authenticated;


-- post_likes has a primary key on (post_id, user_id). Allow the owner to
-- change a reaction value safely through the idempotent upsert used by mobile.
DROP POLICY IF EXISTS "post likes own update" ON public.post_likes;
CREATE POLICY "post likes own update"
ON public.post_likes
FOR UPDATE
TO authenticated
USING (user_id = auth.uid())
WITH CHECK (user_id = auth.uid());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.post_likes TO authenticated;
