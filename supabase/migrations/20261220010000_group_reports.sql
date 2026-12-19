-- Allow an authenticated member to report a group without exposing report records.
create table public.group_reports (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  reporter_id uuid not null references auth.users(id) on delete cascade,
  reason text not null check (reason in ('spam', 'harassment', 'inappropriate_content', 'other')),
  details text null check (details is null or char_length(details) <= 1000),
  status text not null default 'PENDING' check (status in ('PENDING', 'REVIEWED', 'DISMISSED', 'ACTIONED')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz null
);

create index group_reports_status_created_at_idx
  on public.group_reports (status, created_at desc);

create unique index group_reports_one_pending_per_reporter_idx
  on public.group_reports (conversation_id, reporter_id)
  where status = 'PENDING';

alter table public.group_reports enable row level security;
revoke all on table public.group_reports from public, anon, authenticated;

create or replace function public.report_group(
  p_conversation_id uuid,
  p_reason text,
  p_details text default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_reporter uuid := auth.uid();
  v_report_id uuid;
  v_reason text := lower(btrim(coalesce(p_reason, '')));
  v_details text := nullif(btrim(p_details), '');
begin
  if v_reporter is null then
    raise exception 'Authentication required';
  end if;

  if v_reason not in ('spam', 'harassment', 'inappropriate_content', 'other') then
    raise exception 'Invalid group report reason';
  end if;

  if v_details is not null and char_length(v_details) > 1000 then
    raise exception 'Report details are too long';
  end if;

  if not exists (
    select 1
    from public.conversations c
    join public.conversation_members m on m.conversation_id = c.id
    where c.id = p_conversation_id
      and c.is_group = true
      and m.user_id = v_reporter
  ) then
    raise exception 'Only a group member can report this group';
  end if;

  insert into public.group_reports (conversation_id, reporter_id, reason, details)
  values (p_conversation_id, v_reporter, v_reason, v_details)
  on conflict (conversation_id, reporter_id) where status = 'PENDING'
  do nothing
  returning id into v_report_id;

  if v_report_id is null then
    select id into v_report_id
    from public.group_reports
    where conversation_id = p_conversation_id
      and reporter_id = v_reporter
      and status = 'PENDING'
    limit 1;
  end if;

  return v_report_id;
end;
$$;

revoke execute on function public.report_group(uuid, text, text) from public, anon;
grant execute on function public.report_group(uuid, text, text) to authenticated;
