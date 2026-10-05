-- Graphe social : amis (suivi réciproque), abonnés, abonnements, suggestions.
-- À exécuter une seule fois (idempotent autant que possible).

-- 1) Interdire de suivre quelqu'un avec qui il existe un blocage
drop policy if exists "follows no follow when blocked" on public.follows;
create policy "follows no follow when blocked" on public.follows
  as restrictive for insert to authenticated
  with check (not public.is_blocked_between(follower_id, following_id));

-- 2) Un blocage supprime les abonnements dans les deux sens
create or replace function public.remove_follows_on_block()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.follows
  where (follower_id = new.blocker_id and following_id = new.blocked_id)
     or (follower_id = new.blocked_id and following_id = new.blocker_id);
  return null;
end;
$$;

revoke execute on function public.remove_follows_on_block() from public, anon, authenticated;

drop trigger if exists blocked_users_remove_follows on public.blocked_users;
create trigger blocked_users_remove_follows
  after insert on public.blocked_users
  for each row execute function public.remove_follows_on_block();

-- 3) Liste sociale : friends | followers | following | suggestions
create or replace function public.get_social_list(
  p_tab text default 'friends',
  p_search text default null,
  p_limit integer default 20,
  p_offset integer default 0
)
returns table (
  id uuid,
  username text,
  name text,
  avatar_url text,
  bio text,
  is_verified boolean,
  i_follow boolean,
  follows_me boolean,
  is_friend boolean,
  mutual_count integer,
  relation_at timestamptz
)
language sql
stable
security invoker
set search_path = public
as $$
  with params as (
    select
      auth.uid() as uid,
      coalesce(p_tab, 'friends') as tab,
      case when nullif(btrim(p_search), '') is null then null
           else '%' || replace(replace(replace(btrim(p_search), '\', '\\'), '%', '\%'), '_', '\_') || '%'
      end as pattern
  ),
  my_following as (
    select f.following_id as uid, f.created_at
    from public.follows f, params pr
    where f.follower_id = pr.uid
  ),
  my_followers as (
    select f.follower_id as uid, f.created_at
    from public.follows f, params pr
    where f.following_id = pr.uid
  ),
  -- amis en commun : personnes que je suis et qui suivent le candidat
  mutuals as (
    select f2.following_id as uid, count(*)::int as n
    from params pr
    join my_following x on pr.tab = 'suggestions'
    join public.follows f2 on f2.follower_id = x.uid
    group by f2.following_id
  ),
  res as (
    select
      p.id, p.username, p.name, p.avatar_url, p.bio, p.is_verified,
      (mf.uid is not null) as i_follow,
      (mr.uid is not null) as follows_me,
      (mf.uid is not null and mr.uid is not null) as is_friend,
      coalesce(mu.n, 0) as mutual_count,
      coalesce(greatest(mf.created_at, mr.created_at), mf.created_at, mr.created_at, p.created_at) as relation_at
    from params pr
    join public.profiles p on p.id <> pr.uid
    left join my_following mf on mf.uid = p.id
    left join my_followers mr on mr.uid = p.id
    left join mutuals mu on mu.uid = p.id
    where
      case pr.tab
        when 'friends' then mf.uid is not null and mr.uid is not null
        when 'followers' then mr.uid is not null
        when 'following' then mf.uid is not null
        when 'suggestions' then mf.uid is null
          and not exists (
            select 1 from public.blocked_users b
            where b.blocker_id = pr.uid and b.blocked_id = p.id
          )
        else false
      end
      and (pr.pattern is null or p.username ilike pr.pattern or p.name ilike pr.pattern)
  )
  select r.id, r.username, r.name, r.avatar_url, r.bio, r.is_verified,
         r.i_follow, r.follows_me, r.is_friend, r.mutual_count, r.relation_at
  from res r
  order by r.mutual_count desc, r.relation_at desc, r.id
  limit greatest(1, least(coalesce(p_limit, 20), 100))
  offset greatest(0, coalesce(p_offset, 0));
$$;

revoke execute on function public.get_social_list(text, text, integer, integer) from public, anon;
grant execute on function public.get_social_list(text, text, integer, integer) to authenticated;

-- 4) Compteurs (amis / abonnés / abonnements)
create or replace function public.get_my_social_counts()
returns table (friends integer, followers integer, following integer)
language sql
stable
security invoker
set search_path = public
as $$
  select
    (select count(*)::int
       from public.follows a
       join public.follows b
         on b.follower_id = a.following_id and b.following_id = a.follower_id
      where a.follower_id = auth.uid()),
    (select count(*)::int from public.follows where following_id = auth.uid()),
    (select count(*)::int from public.follows where follower_id = auth.uid());
$$;

revoke execute on function public.get_my_social_counts() from public, anon;
grant execute on function public.get_my_social_counts() to authenticated;

-- 5) Retirer un abonné
create or replace function public.remove_follower(p_user uuid)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.follows
  where follower_id = p_user and following_id = auth.uid();
$$;

revoke execute on function public.remove_follower(uuid) from public, anon;
grant execute on function public.remove_follower(uuid) to authenticated;

-- 6) Conversation privée : retrouve la discussion 1-à-1 (jamais un groupe) ou la crée
create or replace function public.get_or_create_direct_conversation(p_other uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  cid uuid;
begin
  if me is null then
    raise exception 'Non authentifié';
  end if;
  if p_other is null or p_other = me then
    raise exception 'Destinataire invalide';
  end if;
  if public.is_blocked_between(me, p_other) then
    raise exception 'Impossible de contacter cet utilisateur';
  end if;

  perform pg_advisory_xact_lock(
    hashtext(least(me::text, p_other::text) || greatest(me::text, p_other::text))
  );

  select c.id into cid
  from public.conversations c
  where c.is_group = false
    and exists (select 1 from public.conversation_members m where m.conversation_id = c.id and m.user_id = me)
    and exists (select 1 from public.conversation_members m where m.conversation_id = c.id and m.user_id = p_other)
    and (select count(*) from public.conversation_members m where m.conversation_id = c.id) = 2
  order by c.created_at
  limit 1;

  if cid is null then
    insert into public.conversations (created_by, is_group)
    values (me, false)
    returning id into cid;

    insert into public.conversation_members (conversation_id, user_id, role)
    values (cid, me, 'admin'), (cid, p_other, 'member');
  end if;

  return cid;
end;
$$;

revoke execute on function public.get_or_create_direct_conversation(uuid) from public, anon;
grant execute on function public.get_or_create_direct_conversation(uuid) to authenticated;

-- 7) Index
create index if not exists follows_following_created_idx on public.follows (following_id, created_at desc);
create index if not exists follows_follower_created_idx on public.follows (follower_id, created_at desc);
