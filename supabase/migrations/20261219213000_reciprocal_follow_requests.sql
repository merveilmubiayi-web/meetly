-- Meetly relationship workflow: requests are always explicit, acceptance is reciprocal.
-- SECURITY DEFINER functions expose only the authenticated caller's relationship state.
CREATE OR REPLACE FUNCTION public.get_relationship_state(p_other_user uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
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

CREATE OR REPLACE FUNCTION public.accept_follow_request(p_requester_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  v_status text;
BEGIN
  IF auth.uid() IS NULL OR p_requester_id IS NULL OR p_requester_id = auth.uid() THEN
    RAISE EXCEPTION 'Invalid follow request' USING ERRCODE = '22023';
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

REVOKE ALL ON FUNCTION public.get_relationship_state(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.accept_follow_request(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_relationship_state(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.accept_follow_request(uuid) TO authenticated;
