create or replace function public.can_view_profile(p_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = p_profile_id
      and (p.id = (select auth.uid()) or p.is_public)
  );
$$;

revoke all on function public.can_view_profile(uuid) from public, anon;
grant execute on function public.can_view_profile(uuid) to authenticated, service_role;

drop policy if exists "profiles read authenticated" on public.profiles;
drop policy if exists "profiles read visible" on public.profiles;
create policy "profiles read visible" on public.profiles
  for select to authenticated using (public.can_view_profile(id));

drop policy if exists "posts read authenticated" on public.posts;
drop policy if exists "posts read visible" on public.posts;
create policy "posts read visible" on public.posts
  for select to authenticated using (public.can_view_profile(author_id));

drop policy if exists "stories read authenticated" on public.stories;
drop policy if exists "stories read visible" on public.stories;
create policy "stories read visible" on public.stories
  for select to authenticated using (public.can_view_profile(author_id));

drop policy if exists "comments read authenticated" on public.comments;
drop policy if exists "comments read visible" on public.comments;
create policy "comments read visible" on public.comments
  for select to authenticated using (
    exists (select 1 from public.posts p where p.id = post_id)
  );

drop policy if exists "post likes read authenticated" on public.post_likes;
drop policy if exists "post likes read visible" on public.post_likes;
create policy "post likes read visible" on public.post_likes
  for select to authenticated using (
    exists (select 1 from public.posts p where p.id = post_id)
  );

drop policy if exists "follows read authenticated" on public.follows;
drop policy if exists "follows read visible" on public.follows;
create policy "follows read visible" on public.follows
  for select to authenticated using (
    follower_id = (select auth.uid())
    or following_id = (select auth.uid())
    or (public.can_view_profile(follower_id) and public.can_view_profile(following_id))
  );

drop policy if exists "story comments read authenticated" on public.story_comments;
drop policy if exists "story comments read visible" on public.story_comments;
create policy "story comments read visible" on public.story_comments
  for select to authenticated using (
    exists (select 1 from public.stories s where s.id = story_id)
  );

drop policy if exists "story reactions read authenticated" on public.story_reactions;
drop policy if exists "story reactions read visible" on public.story_reactions;
create policy "story reactions read visible" on public.story_reactions
  for select to authenticated using (
    exists (select 1 from public.stories s where s.id = story_id)
  );

drop policy if exists "post hashtags read authenticated" on public.post_hashtags;
drop policy if exists "post hashtags read visible" on public.post_hashtags;
create policy "post hashtags read visible" on public.post_hashtags
  for select to authenticated using (
    exists (select 1 from public.posts p where p.id = post_id)
  );

drop policy if exists "call sessions public live access" on public.call_sessions;
create policy "call sessions public live access" on public.call_sessions
  for select to authenticated using (
    call_type = 'live' and status = 'started' and public.can_view_profile(initiated_by)
  );