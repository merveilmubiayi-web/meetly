-- Liste de conversations v2 : filtre "groupes", appels manqués non lus,
-- extrait du message trouvé par la recherche, total de non lus.

drop function if exists public.get_chat_list(text, text, integer, integer);

create function public.get_chat_list(
  p_search text default null,
  p_filter text default 'inbox',
  p_limit integer default 30,
  p_offset integer default 0
)
returns table (
  conversation_id uuid,
  is_group boolean,
  title text,
  other_user_id uuid,
  other_name text,
  other_username text,
  other_avatar_url text,
  last_message_id uuid,
  last_message_body text,
  last_message_media_type text,
  last_message_sender_id uuid,
  last_message_at timestamptz,
  unread_count integer,
  unread_calls integer,
  last_call_id uuid,
  last_call_type text,
  last_call_status text,
  last_call_initiated_by uuid,
  last_call_at timestamptz,
  has_received_call boolean,
  has_missed_call boolean,
  search_match_body text,
  last_activity_at timestamptz
)
language sql
stable
security invoker
set search_path = public
as $$
  with params as (
    select
      auth.uid() as uid,
      case when nullif(btrim(p_search), '') is null then null
           else '%' || replace(replace(replace(btrim(p_search), '\', '\\'), '%', '\%'), '_', '\_') || '%'
      end as pattern,
      coalesce(p_filter, 'inbox') as flt
  ),
  enriched as (
    select
      c.id as cid, c.is_group as grp, c.title as ttl, c.created_at as c_created,
      o.user_id as other_id,
      p.name as o_name, p.username as o_username, p.avatar_url as o_avatar,
      lm.id as lm_id, lm.body as lm_body, lm.media_type as lm_type, lm.sender_id as lm_sender, lm.created_at as lm_at,
      (
        select count(*)::int from public.messages x
        where x.conversation_id = c.id
          and x.sender_id <> pr.uid
          and x.deleted_at is null
          and x.created_at > coalesce(m.last_read_at, m.joined_at)
      ) as unread,
      (
        select count(*)::int from public.call_sessions s
        where s.conversation_id = c.id
          and s.initiated_by <> pr.uid
          and s.started_at > coalesce(m.last_read_at, m.joined_at)
          and (s.status = 'missed'
               or (s.status = 'ringing' and s.started_at < now() - interval '90 seconds'))
      ) as unread_calls_n,
      lc.id as lc_id, lc.call_type as lc_type, lc.status as lc_status,
      lc.initiated_by as lc_by, lc.started_at as lc_at,
      exists (
        select 1 from public.call_sessions s
        where s.conversation_id = c.id and s.initiated_by <> pr.uid
      ) as got_call,
      exists (
        select 1 from public.call_sessions s
        where s.conversation_id = c.id and s.initiated_by <> pr.uid
          and (s.status = 'missed'
               or (s.status = 'ringing' and s.started_at < now() - interval '90 seconds'))
      ) as got_missed,
      sm.body as sm_body
    from params pr
    join public.conversation_members m on m.user_id = pr.uid
    join public.conversations c on c.id = m.conversation_id
    left join lateral (
      select cm.user_id from public.conversation_members cm
      where cm.conversation_id = c.id and cm.user_id <> pr.uid and not c.is_group
      limit 1
    ) o on true
    left join public.profiles p on p.id = o.user_id
    left join lateral (
      select x.id, x.body, x.media_type, x.sender_id, x.created_at
      from public.messages x
      where x.conversation_id = c.id and x.deleted_at is null
      order by x.created_at desc
      limit 1
    ) lm on true
    left join lateral (
      select s.id, s.call_type, s.status, s.initiated_by, s.started_at
      from public.call_sessions s
      where s.conversation_id = c.id
      order by s.started_at desc
      limit 1
    ) lc on true
    left join lateral (
      select x.body
      from public.messages x
      where pr.pattern is not null
        and x.conversation_id = c.id
        and x.deleted_at is null
        and x.media_type = 'text'
        and x.body ilike pr.pattern
      order by x.created_at desc
      limit 1
    ) sm on true
  )
  select
    e.cid, e.grp, e.ttl,
    e.other_id, e.o_name, e.o_username, e.o_avatar,
    e.lm_id, e.lm_body, e.lm_type, e.lm_sender, e.lm_at,
    e.unread, e.unread_calls_n,
    e.lc_id, e.lc_type, e.lc_status, e.lc_by, e.lc_at,
    e.got_call, e.got_missed,
    e.sm_body,
    greatest(e.lm_at, e.lc_at, e.c_created) as last_activity
  from enriched e
  cross join params pr
  where
    (pr.flt in ('inbox', 'all')
      or (pr.flt = 'unread' and (e.unread > 0 or e.unread_calls_n > 0))
      or (pr.flt = 'groups' and e.grp)
      or (pr.flt = 'received_calls' and e.got_call)
      or (pr.flt = 'missed_calls' and e.got_missed))
    and (
      pr.pattern is null
      or e.ttl ilike pr.pattern
      or e.o_name ilike pr.pattern
      or e.o_username ilike pr.pattern
      or e.sm_body is not null
    )
  order by last_activity desc
  limit greatest(1, least(coalesce(p_limit, 30), 200))
  offset greatest(0, coalesce(p_offset, 0));
$$;

revoke execute on function public.get_chat_list(text, text, integer, integer) from public, anon;
grant execute on function public.get_chat_list(text, text, integer, integer) to authenticated;

-- Nombre de conversations avec au moins un message ou un appel manqué non lu
create or replace function public.get_chat_unread_total()
returns integer
language sql
stable
security invoker
set search_path = public
as $$
  select count(*)::int
  from public.conversation_members m
  where m.user_id = auth.uid()
    and (
      exists (
        select 1 from public.messages x
        where x.conversation_id = m.conversation_id
          and x.sender_id <> m.user_id
          and x.deleted_at is null
          and x.created_at > coalesce(m.last_read_at, m.joined_at)
      )
      or exists (
        select 1 from public.call_sessions s
        where s.conversation_id = m.conversation_id
          and s.initiated_by <> m.user_id
          and s.started_at > coalesce(m.last_read_at, m.joined_at)
          and (s.status = 'missed'
               or (s.status = 'ringing' and s.started_at < now() - interval '90 seconds'))
      )
    );
$$;

revoke execute on function public.get_chat_unread_total() from public, anon;
grant execute on function public.get_chat_unread_total() to authenticated;
