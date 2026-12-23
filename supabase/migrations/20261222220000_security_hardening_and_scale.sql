-- Appliquée en production le 22/12/2026 (projet Supabase de Meetly).
revoke insert, update, delete, truncate on all tables in schema public from anon;
revoke truncate on all tables in schema public from authenticated;
drop policy if exists notifications_insert_sender on public.notifications;
create policy notifications_insert_sender on public.notifications for insert to authenticated
  with check (sender_id = (select auth.uid()) and not private.is_blocked_between(recipient_id));
create or replace function private.guard_membership_rejoin() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated','anon') and old.left_at is not null and new.left_at is distinct from old.left_at then
    raise exception 'Réintégration non autorisée' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists zz_guard_membership_rejoin on public.conversation_members;
create trigger zz_guard_membership_rejoin before update on public.conversation_members
  for each row execute function private.guard_membership_rejoin();
create or replace function private.guard_post_integrity() returns trigger
language plpgsql set search_path = '' as $$
declare v_name text;
begin
  if current_user not in ('authenticated','anon') then return new; end if;
  if tg_op = 'INSERT' then
    new.likes_count := 0; new.comments_count := 0;
  else
    new.likes_count := old.likes_count; new.comments_count := old.comments_count;
    new.liked_by := old.liked_by; new.latest_comments := old.latest_comments;
  end if;
  select coalesce(nullif(p.name,''), nullif(p.username,'')) into v_name from public.profiles p where p.id = new.author_id;
  if v_name is not null then new.author_name := v_name; end if;
  return new;
end $$;
drop trigger if exists zz_guard_post_integrity on public.posts;
create trigger zz_guard_post_integrity before insert or update on public.posts
  for each row execute function private.guard_post_integrity();
create index if not exists comments_author_id_idx on public.comments(author_id);
create index if not exists comments_reply_to_id_idx on public.comments(reply_to_id);
create index if not exists conversations_created_by_id_idx on public.conversations(created_by_id);
create index if not exists messages_reply_to_id_idx on public.messages(reply_to_id);
create index if not exists notifications_sender_id_idx on public.notifications(sender_id);
create index if not exists post_likes_user_id_idx on public.post_likes(user_id);
create index if not exists support_messages_user_id_idx on public.support_messages(user_id);
create index if not exists verification_requests_user_id_idx on public.verification_requests(user_id);
do $$
declare t text;
begin
  for t in select tablename from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename in ('posts','profiles')
  loop execute format('alter publication supabase_realtime drop table public.%I', t); end loop;
end $$;
