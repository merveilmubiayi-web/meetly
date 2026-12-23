create table if not exists public.post_likes (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  reaction text not null default 'like' check (reaction in ('like','love','haha','wow','sad','angry')),
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
alter table public.post_likes enable row level security;
revoke all on public.post_likes from anon, authenticated;
grant select, insert, delete on public.post_likes to authenticated;
grant update (post_id, user_id, reaction) on public.post_likes to authenticated;
drop policy if exists post_likes_select_visible on public.post_likes;
create policy post_likes_select_visible on public.post_likes for select to authenticated
  using (exists (select 1 from public.posts p where p.id = post_likes.post_id));
drop policy if exists post_likes_insert_own on public.post_likes;
create policy post_likes_insert_own on public.post_likes for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.posts p where p.id = post_likes.post_id));
drop policy if exists post_likes_update_own on public.post_likes;
create policy post_likes_update_own on public.post_likes for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and exists (select 1 from public.posts p where p.id = post_likes.post_id));
drop policy if exists post_likes_delete_own on public.post_likes;
create policy post_likes_delete_own on public.post_likes for delete to authenticated
  using (user_id = (select auth.uid()));

create or replace function private.mirror_post_like() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' or (tg_op = 'UPDATE' and (old.post_id, old.user_id) is distinct from (new.post_id, new.user_id)) then
    delete from public.post_reactions where post_id = old.post_id and user_id = old.user_id;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  insert into public.post_reactions (post_id, user_id) values (new.post_id, new.user_id) on conflict do nothing;
  return new;
end $$;
revoke all on function private.mirror_post_like() from public, anon, authenticated;
drop trigger if exists post_likes_mirror on public.post_likes;
create trigger post_likes_mirror after insert or update or delete on public.post_likes
  for each row execute function private.mirror_post_like();
insert into public.post_likes (post_id, user_id, created_at)
  select post_id, user_id, created_at from public.post_reactions on conflict do nothing;
