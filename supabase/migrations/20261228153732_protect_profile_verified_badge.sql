-- public.profiles.is_verified ne doit être écrit que côté serveur.
revoke insert, update on public.profiles from authenticated, anon;
-- Recreate the exact write grants, excluding is_verified.
revoke insert (is_verified), update (is_verified) on public.profiles from authenticated, anon;
grant insert (id,name,username,phone_number,avatar_url,cover_url,bio,region,is_public,language,created_at,updated_at,last_seen,algorithm_preferences,notification_settings,comment_permission) on public.profiles to authenticated;
grant update (id,name,username,phone_number,avatar_url,cover_url,bio,region,is_public,language,updated_at,last_seen,algorithm_preferences,notification_settings,comment_permission) on public.profiles to authenticated;
