create table if not exists public.support_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  message text not null check (char_length(message) between 1 and 5000),
  created_at timestamptz not null default now()
);
create table if not exists public.verification_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  reason text not null check (char_length(reason) between 1 and 2000),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz not null default now()
);
alter table public.support_messages enable row level security;
alter table public.verification_requests enable row level security;
revoke all on public.support_messages, public.verification_requests from anon, authenticated;
grant select, insert on public.support_messages, public.verification_requests to authenticated;
drop policy if exists support_insert_own on public.support_messages;
create policy support_insert_own on public.support_messages for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists support_select_own on public.support_messages;
create policy support_select_own on public.support_messages for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists verification_insert_own on public.verification_requests;
create policy verification_insert_own on public.verification_requests for insert to authenticated with check (user_id = (select auth.uid()) and status = 'pending');
drop policy if exists verification_select_own on public.verification_requests;
create policy verification_select_own on public.verification_requests for select to authenticated using (user_id = (select auth.uid()));
