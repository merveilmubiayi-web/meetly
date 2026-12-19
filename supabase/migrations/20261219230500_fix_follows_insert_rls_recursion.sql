-- Prevent follows INSERT policy from re-entering profiles RLS.
-- The previous EXISTS(public.profiles) check evaluated profiles SELECT policies,
-- which query follows and caused PostgreSQL 42P17 infinite recursion.
DROP POLICY IF EXISTS follows_insert_pending_own ON public.follows;
CREATE POLICY follows_insert_pending_own
ON public.follows
FOR INSERT
TO authenticated
WITH CHECK (
  follower_id = (SELECT auth.uid())
  AND follower_id <> following_id
  AND (
    status = 'PENDING'::"FollowStatus"
    OR (
      status = 'ACCEPTED'::"FollowStatus"
      AND private.is_public_profile(following_id)
    )
  )
  AND NOT private.is_blocked_between(following_id)
);
