-- Reflète la production, où la colonne existe déjà (sans effet dessus). Utile pour une base neuve.
alter table public.call_sessions
  add column if not exists expires_at timestamptz not null default (now() + interval '2 hours');
