-- Break the follows <-> profiles RLS dependency cycle.
-- The helper reads only the public visibility flag and executes with the
-- function owner's privileges so the profiles RLS policy is not re-entered.
CREATE OR REPLACE FUNCTION private.is_public_profile(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'auth', 'pg_temp'
SET row_security TO 'off'
AS $function$
  SELECT COALESCE((
    SELECT p.is_public
    FROM public.profiles AS p
    WHERE p.id = p_user_id
    LIMIT 1
  ), false);
$function$;

REVOKE ALL ON FUNCTION private.is_public_profile(uuid) FROM PUBLIC;
GRANT USAGE ON SCHEMA private TO authenticated;
GRANT EXECUTE ON FUNCTION private.is_public_profile(uuid) TO authenticated;

DROP POLICY IF EXISTS follows_select_participant ON public.follows;

CREATE POLICY follows_select_participant
ON public.follows
FOR SELECT
TO authenticated
USING (
  follower_id = (SELECT auth.uid())
  OR following_id = (SELECT auth.uid())
  OR (
    status = 'ACCEPTED'::"FollowStatus"
    AND private.is_public_profile(following_id)
    AND NOT private.is_blocked_between(following_id)
  )
);
