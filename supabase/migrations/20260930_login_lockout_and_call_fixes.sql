-- =====================================================================
-- 1) VERROUILLAGE DE CONNEXION (côté serveur)
--    3 échecs -> 30 min, 3 échecs -> 1 h, 3 échecs -> 24 h, 3 échecs -> compte bloqué
-- =====================================================================
create table if not exists public.login_attempts (
  email        text primary key,
  fail_count   int  not null default 0,   -- échecs dans le palier en cours
  lock_level   int  not null default 0,   -- nombre de verrouillages déjà subis
  locked_until timestamptz,
  blocked      boolean not null default false,
  updated_at   timestamptz not null default now()
);

-- RLS activé SANS policy : la table n'est accessible que via les fonctions ci-dessous.
alter table public.login_attempts enable row level security;

create or replace function public.check_login_lock(p_email text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  e text := lower(trim(p_email));
  r public.login_attempts;
begin
  select * into r from public.login_attempts where email = e;
  if not found then
    return jsonb_build_object('blocked', false, 'locked', false, 'seconds_left', 0, 'attempts_left', 3);
  end if;
  if r.blocked then
    return jsonb_build_object('blocked', true, 'locked', true, 'seconds_left', 0, 'attempts_left', 0);
  end if;
  if r.locked_until is not null and r.locked_until > now() then
    return jsonb_build_object('blocked', false, 'locked', true,
      'seconds_left', ceil(extract(epoch from (r.locked_until - now())))::int, 'attempts_left', 0);
  end if;
  return jsonb_build_object('blocked', false, 'locked', false, 'seconds_left', 0,
    'attempts_left', greatest(3 - r.fail_count, 0));
end $$;

create or replace function public.register_login_failure(p_email text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  e text := lower(trim(p_email));
  r public.login_attempts;
  lock_interval interval;
begin
  if e is null or e = '' or length(e) > 254 then
    return jsonb_build_object('blocked', false, 'locked', false, 'seconds_left', 0, 'attempts_left', 3);
  end if;

  insert into public.login_attempts (email) values (e) on conflict (email) do nothing;
  select * into r from public.login_attempts where email = e for update;

  if r.blocked then
    return jsonb_build_object('blocked', true, 'locked', true, 'seconds_left', 0, 'attempts_left', 0);
  end if;

  -- Déjà verrouillé : on ne compte pas d'échec supplémentaire
  if r.locked_until is not null and r.locked_until > now() then
    return jsonb_build_object('blocked', false, 'locked', true,
      'seconds_left', ceil(extract(epoch from (r.locked_until - now())))::int, 'attempts_left', 0);
  end if;

  r.fail_count := r.fail_count + 1;

  if r.fail_count >= 3 then
    r.lock_level := r.lock_level + 1;
    r.fail_count := 0;
    if r.lock_level >= 4 then
      update public.login_attempts
         set blocked = true, fail_count = 0, lock_level = r.lock_level, locked_until = null, updated_at = now()
       where email = e;
      return jsonb_build_object('blocked', true, 'locked', true, 'seconds_left', 0, 'attempts_left', 0);
    end if;
    lock_interval := case r.lock_level when 1 then interval '30 minutes'
                                       when 2 then interval '1 hour'
                                       else interval '24 hours' end;
    update public.login_attempts
       set fail_count = 0, lock_level = r.lock_level, locked_until = now() + lock_interval, updated_at = now()
     where email = e;
    return jsonb_build_object('blocked', false, 'locked', true,
      'seconds_left', extract(epoch from lock_interval)::int, 'attempts_left', 0);
  end if;

  update public.login_attempts set fail_count = r.fail_count, updated_at = now() where email = e;
  return jsonb_build_object('blocked', false, 'locked', false, 'seconds_left', 0, 'attempts_left', 3 - r.fail_count);
end $$;

-- Réinitialisation après une connexion réussie : réservée à l'utilisateur connecté avec CET e-mail
-- (sinon n'importe qui pourrait remettre les compteurs à zéro).
create or replace function public.register_login_success(p_email text)
returns void
language plpgsql security definer set search_path = public as $$
declare e text := lower(trim(p_email));
begin
  if lower(coalesce(auth.jwt() ->> 'email', '')) <> e then return; end if;
  update public.login_attempts
     set fail_count = 0, lock_level = 0, locked_until = null, updated_at = now()
   where email = e and blocked = false;
end $$;

revoke all on function public.check_login_lock(text)       from public;
revoke all on function public.register_login_failure(text) from public;
revoke all on function public.register_login_success(text) from public;
grant execute on function public.check_login_lock(text)       to anon, authenticated;
grant execute on function public.register_login_failure(text) to anon, authenticated;
grant execute on function public.register_login_success(text) to authenticated;

-- Débloquer un compte à la main (SQL Editor, avec le rôle admin) :
--   update public.login_attempts
--      set blocked = false, fail_count = 0, lock_level = 0, locked_until = null
--    where email = 'adresse@exemple.com';

-- =====================================================================
-- 2) call_sessions : le code écrit des statuts/colonnes que le schéma refuse
--    ('ringing', 'accepted', 'connected', connected_at) -> appels et lives échouaient en silence
-- =====================================================================
alter table public.call_sessions add column if not exists connected_at timestamptz;
alter table public.call_sessions drop constraint if exists call_sessions_status_check;
alter table public.call_sessions
  add constraint call_sessions_status_check
  check (status in ('ringing', 'accepted', 'connected', 'started', 'ended', 'missed', 'rejected'));
