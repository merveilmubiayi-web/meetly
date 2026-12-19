CREATE OR REPLACE FUNCTION private.comment_parent_matches_post(p_parent_id uuid, p_post_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'auth', 'pg_temp'
SET row_security TO 'off'
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.comments AS parent
    WHERE parent.id = p_parent_id
      AND parent.post_id = p_post_id
      AND parent.deleted_at IS NULL
  );
$function$;

REVOKE ALL ON FUNCTION private.comment_parent_matches_post(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.comment_parent_matches_post(uuid, uuid) TO authenticated;

DROP POLICY IF EXISTS comments_insert_visible ON public.comments;
CREATE POLICY comments_insert_visible
ON public.comments
FOR INSERT
TO authenticated
WITH CHECK (
  author_id = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.posts AS p
    WHERE p.id = comments.post_id
  )
  AND (
    reply_to_id IS NULL
    OR private.comment_parent_matches_post(reply_to_id, post_id)
  )
);
