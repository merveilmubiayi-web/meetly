alter table public.call_sessions
  add column audience text not null default 'public' check (audience in ('public','followers'));

-- Restrictive : s'ajoute aux règles existantes (blocage, live actif).
create policy call_sessions_live_audience on public.call_sessions
  as restrictive for select to authenticated
  using (
    call_type <> 'live'
    or audience = 'public'
    or initiated_by = (select auth.uid())
    or exists (select 1 from public.follows f
               where f.follower_id = (select auth.uid())
                 and f.following_id = call_sessions.initiated_by
                 and f.status = 'ACCEPTED')
  );
