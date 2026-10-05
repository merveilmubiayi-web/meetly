alter table public.call_sessions
  drop constraint if exists call_sessions_status_check;

alter table public.call_sessions
  add constraint call_sessions_status_check
  check (status in ('started', 'ringing', 'accepted', 'connected', 'ended', 'missed', 'rejected'));