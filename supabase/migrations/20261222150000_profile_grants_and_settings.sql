grant update (id, last_seen) on public.profiles to authenticated;
alter table public.profiles
  add column if not exists algorithm_preferences jsonb not null default '{"boostFriends":true,"showNewPostsFirst":true,"reduceSponsored":false}'::jsonb,
  add column if not exists notification_settings jsonb not null default '{"likes":true,"comments":true,"newFollowers":true,"liveFriends":true}'::jsonb;
grant insert (algorithm_preferences, notification_settings), update (algorithm_preferences, notification_settings) on public.profiles to authenticated;
