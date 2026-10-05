-- Migration : présence par heartbeat + découverte des lives actifs
--
-- 1) profiles.last_seen : remplace l'ancien canal Supabase Presence global
--    (voir src/utils/presenceManager.js) par un simple horodatage mis à jour
--    par chaque client toutes les 30s — ne scale pas de la même façon qu'un
--    canal Presence partagé par tous les utilisateurs connectés.
--
-- 2) Policy de lecture publique des lives en cours : sans elle, un
--    spectateur ne peut voir AUCUNE ligne call_sessions d'un live démarré
--    par quelqu'un d'autre (la policy existante limite l'accès à l'auteur du
--    live ou aux membres de la conversation associée — or un live n'a pas de
--    conversation_id). Cette nouvelle policy n'élargit l'accès QUE pour les
--    lignes call_type = 'live' et status = 'started' : les appels audio/vidéo
--    1:1 restent strictement privés comme avant.
--
-- À exécuter manuellement dans le SQL Editor de ton projet Supabase (ou via
-- `supabase db push` si tu utilises la CLI) — ce fichier seul ne suffit pas,
-- il documente le changement à appliquer à la base de données réelle.

-- 3) profiles.language : préférence de langue de l'utilisateur, choisie depuis
--    Paramètres → Langue (liste de langues avec drapeaux). Par défaut 'fr'.
--    Note : seule la préférence est enregistrée ici — traduire réellement les
--    textes de l'app (i18n) est un chantier séparé, non couvert par ce fichier.

alter table public.profiles
  add column if not exists language text not null default 'fr';

alter table public.profiles
  add column if not exists last_seen timestamptz;

drop policy if exists "call sessions public live access" on public.call_sessions;
create policy "call sessions public live access"
on public.call_sessions
for select to authenticated
using (call_type = 'live' and status = 'started');
