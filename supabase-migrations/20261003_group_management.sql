-- Groupes : le créateur est l'administrateur principal (conversations.created_by).
--   Administrateur principal : ajoute, retire n'importe qui, nomme / retire des admins,
--                              renomme, supprime le groupe. S'il quitte, le rôle est transféré.
--   Administrateur           : ajoute des membres, retire des membres simples, renomme.
--   Membre                   : lit, écrit, quitte le groupe.
-- Toutes les actions passent par des fonctions qui vérifient les droits côté serveur.

-- 0) Types de messages réellement envoyés par l'app (documents, positions, sondages étaient refusés)
alter table public.messages drop constraint if exists messages_media_type_check;
alter table public.messages
  add constraint messages_media_type_check
  check (media_type in ('text', 'audio', 'image', 'video', 'document', 'location', 'poll', 'file'));

-- 1) Deux personnes sont "connectées" si l'une suit l'autre
create or replace function public.are_connected(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.follows
    where (follower_id = a and following_id = b)
       or (follower_id = b and following_id = a)
  );
$$;

revoke execute on function public.are_connected(uuid, uuid) from public, anon;
grant execute on function public.are_connected(uuid, uuid) to authenticated;

-- 2) Création d'un groupe
create or replace function public.create_group(p_title text, p_member_ids uuid[] default '{}')
returns table (group_id uuid, skipped_count integer)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  me uuid := auth.uid();
  v_title text := btrim(coalesce(p_title, ''));
  cid uuid;
  target uuid;
  added integer := 0;
  skipped integer := 0;
begin
  if me is null then
    raise exception 'Non authentifié';
  end if;
  if char_length(v_title) < 1 or char_length(v_title) > 60 then
    raise exception 'Le nom du groupe doit contenir entre 1 et 60 caractères';
  end if;

  insert into public.conversations (created_by, is_group, title)
  values (me, true, v_title)
  returning id into cid;

  insert into public.conversation_members (conversation_id, user_id, role)
  values (cid, me, 'admin');

  for target in
    select distinct x from unnest(coalesce(p_member_ids, '{}'::uuid[])) as x
    where x is not null and x <> me
  loop
    if added >= 255
       or not exists (select 1 from public.profiles pr where pr.id = target)
       or not public.are_connected(me, target)
       or public.is_blocked_between(me, target) then
      skipped := skipped + 1;
    else
      insert into public.conversation_members (conversation_id, user_id, role)
      values (cid, target, 'member');
      added := added + 1;
    end if;
  end loop;

  group_id := cid;
  skipped_count := skipped;
  return next;
end;
$$;

revoke execute on function public.create_group(text, uuid[]) from public, anon;
grant execute on function public.create_group(text, uuid[]) to authenticated;

-- 3) Ajouter des membres (administrateurs)
create or replace function public.add_group_members(p_conversation_id uuid, p_user_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  me uuid := auth.uid();
  target uuid;
  added integer := 0;
  size integer;
begin
  if me is null then
    raise exception 'Non authentifié';
  end if;
  if not exists (select 1 from public.conversations c where c.id = p_conversation_id and c.is_group) then
    raise exception 'Groupe introuvable';
  end if;
  if not exists (
    select 1 from public.conversation_members m
    where m.conversation_id = p_conversation_id and m.user_id = me and m.role = 'admin'
  ) then
    raise exception 'Seuls les administrateurs peuvent ajouter des membres';
  end if;

  select count(*) into size from public.conversation_members m where m.conversation_id = p_conversation_id;

  for target in
    select distinct x from unnest(coalesce(p_user_ids, '{}'::uuid[])) as x where x is not null
  loop
    exit when size + added >= 256;
    continue when exists (
      select 1 from public.conversation_members m
      where m.conversation_id = p_conversation_id and m.user_id = target
    );
    continue when not exists (select 1 from public.profiles pr where pr.id = target);
    continue when not public.are_connected(me, target) or public.is_blocked_between(me, target);

    insert into public.conversation_members (conversation_id, user_id, role)
    values (p_conversation_id, target, 'member');
    added := added + 1;
  end loop;

  return added;
end;
$$;

revoke execute on function public.add_group_members(uuid, uuid[]) from public, anon;
grant execute on function public.add_group_members(uuid, uuid[]) to authenticated;

-- 4) Retirer un membre
create or replace function public.remove_group_member(p_conversation_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  me uuid := auth.uid();
  owner_id uuid;
  my_role text;
  target_role text;
begin
  if me is null then
    raise exception 'Non authentifié';
  end if;

  select c.created_by into owner_id
  from public.conversations c where c.id = p_conversation_id and c.is_group;
  if owner_id is null then
    raise exception 'Groupe introuvable';
  end if;

  select m.role into my_role
  from public.conversation_members m where m.conversation_id = p_conversation_id and m.user_id = me;
  if my_role is distinct from 'admin' then
    raise exception 'Réservé aux administrateurs';
  end if;
  if p_user_id = me then
    raise exception 'Utilisez « Quitter le groupe »';
  end if;
  if p_user_id = owner_id then
    raise exception 'L''administrateur principal ne peut pas être retiré';
  end if;

  select m.role into target_role
  from public.conversation_members m where m.conversation_id = p_conversation_id and m.user_id = p_user_id;
  if target_role is null then
    raise exception 'Ce membre ne fait pas partie du groupe';
  end if;
  if target_role = 'admin' and me <> owner_id then
    raise exception 'Seul l''administrateur principal peut retirer un administrateur';
  end if;

  delete from public.conversation_members
  where conversation_id = p_conversation_id and user_id = p_user_id;
end;
$$;

revoke execute on function public.remove_group_member(uuid, uuid) from public, anon;
grant execute on function public.remove_group_member(uuid, uuid) to authenticated;

-- 5) Nommer / retirer un administrateur (administrateur principal uniquement)
create or replace function public.set_group_admin(p_conversation_id uuid, p_user_id uuid, p_is_admin boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  me uuid := auth.uid();
  owner_id uuid;
begin
  if me is null then
    raise exception 'Non authentifié';
  end if;

  select c.created_by into owner_id
  from public.conversations c where c.id = p_conversation_id and c.is_group;
  if owner_id is null then
    raise exception 'Groupe introuvable';
  end if;
  if me <> owner_id then
    raise exception 'Seul l''administrateur principal peut nommer ou retirer des administrateurs';
  end if;
  if p_user_id = owner_id then
    raise exception 'Le rôle de l''administrateur principal ne peut pas être modifié';
  end if;

  update public.conversation_members
  set role = case when p_is_admin then 'admin' else 'member' end
  where conversation_id = p_conversation_id and user_id = p_user_id;

  if not found then
    raise exception 'Ce membre ne fait pas partie du groupe';
  end if;
end;
$$;

revoke execute on function public.set_group_admin(uuid, uuid, boolean) from public, anon;
grant execute on function public.set_group_admin(uuid, uuid, boolean) to authenticated;

-- 6) Renommer le groupe (administrateurs)
create or replace function public.rename_group(p_conversation_id uuid, p_title text)
returns void
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  me uuid := auth.uid();
  v_title text := btrim(coalesce(p_title, ''));
begin
  if me is null then
    raise exception 'Non authentifié';
  end if;
  if char_length(v_title) < 1 or char_length(v_title) > 60 then
    raise exception 'Le nom du groupe doit contenir entre 1 et 60 caractères';
  end if;
  if not exists (
    select 1
    from public.conversation_members m
    join public.conversations c on c.id = m.conversation_id and c.is_group
    where m.conversation_id = p_conversation_id and m.user_id = me and m.role = 'admin'
  ) then
    raise exception 'Réservé aux administrateurs';
  end if;

  update public.conversations set title = v_title where id = p_conversation_id;
end;
$$;

revoke execute on function public.rename_group(uuid, text) from public, anon;
grant execute on function public.rename_group(uuid, text) to authenticated;

-- 7) Quitter le groupe (le rôle d'administrateur principal est transféré automatiquement)
create or replace function public.leave_group(p_conversation_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  me uuid := auth.uid();
  owner_id uuid;
  successor uuid;
begin
  if me is null then
    raise exception 'Non authentifié';
  end if;

  select c.created_by into owner_id
  from public.conversations c
  where c.id = p_conversation_id and c.is_group
  for update;
  if owner_id is null then
    raise exception 'Groupe introuvable';
  end if;
  if not exists (
    select 1 from public.conversation_members m
    where m.conversation_id = p_conversation_id and m.user_id = me
  ) then
    raise exception 'Vous ne faites pas partie de ce groupe';
  end if;

  if me = owner_id then
    select m.user_id into successor
    from public.conversation_members m
    where m.conversation_id = p_conversation_id and m.user_id <> me
    order by (m.role = 'admin') desc, m.joined_at asc
    limit 1;

    if successor is null then
      delete from public.conversations where id = p_conversation_id;
      return;
    end if;

    update public.conversations set created_by = successor where id = p_conversation_id;
    update public.conversation_members set role = 'admin'
    where conversation_id = p_conversation_id and user_id = successor;
  end if;

  delete from public.conversation_members
  where conversation_id = p_conversation_id and user_id = me;
end;
$$;

revoke execute on function public.leave_group(uuid) from public, anon;
grant execute on function public.leave_group(uuid) to authenticated;

-- 8) Supprimer le groupe (administrateur principal uniquement)
create or replace function public.delete_group(p_conversation_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'Non authentifié';
  end if;

  delete from public.conversations
  where id = p_conversation_id and is_group and created_by = me;

  if not found then
    raise exception 'Seul l''administrateur principal peut supprimer le groupe';
  end if;
end;
$$;

revoke execute on function public.delete_group(uuid) from public, anon;
grant execute on function public.delete_group(uuid) to authenticated;

-- 9) Liste des membres (visible uniquement par les membres grâce aux règles d'accès)
create or replace function public.get_group_members(p_conversation_id uuid)
returns table (
  user_id uuid,
  name text,
  username text,
  avatar_url text,
  role text,
  is_owner boolean,
  joined_at timestamptz
)
language sql
stable
security invoker
set search_path = public
as $$
  select m.user_id, p.name, p.username, p.avatar_url, m.role,
         (c.created_by = m.user_id) as is_owner, m.joined_at
  from public.conversation_members m
  join public.conversations c on c.id = m.conversation_id and c.is_group
  left join public.profiles p on p.id = m.user_id
  where m.conversation_id = p_conversation_id
  order by (c.created_by = m.user_id) desc,
           (m.role = 'admin') desc,
           lower(coalesce(p.name, p.username, '')),
           m.user_id;
$$;

revoke execute on function public.get_group_members(uuid) from public, anon;
grant execute on function public.get_group_members(uuid) to authenticated;

-- 10) Verrouillage : plus aucune écriture directe sur les groupes depuis l'app
--     (les conversations privées 1-à-1 restent créables directement)
drop policy if exists "conversation members admin write" on public.conversation_members;
drop policy if exists "conversation creator add members" on public.conversation_members;
create policy "conversation creator add dm members" on public.conversation_members
  for insert to authenticated
  with check (exists (
    select 1 from public.conversations c
    where c.id = conversation_members.conversation_id
      and c.created_by = (select auth.uid())
      and c.is_group = false
  ));

drop policy if exists "conversation member update" on public.conversations;
drop policy if exists "conversation creator insert" on public.conversations;
create policy "conversation creator insert dm" on public.conversations
  for insert to authenticated
  with check (created_by = (select auth.uid()) and is_group = false);

-- 11) Sélecteur de membres : onglet "connections" (personnes que je suis ou qui me suivent)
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
        when 'connections' then mf.uid is not null or mr.uid is not null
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
