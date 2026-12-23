create or replace function private.notify_post_author() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_recipient uuid; v_sender uuid; v_type text; v_message text; v_setting text;
begin
  if tg_table_name = 'post_likes' then
    v_sender := new.user_id; v_type := 'like'; v_message := 'a aimé votre publication.'; v_setting := 'likes';
  else
    v_sender := new.author_id; v_type := 'comment'; v_message := 'a commenté votre publication.'; v_setting := 'comments';
  end if;
  select p.author_id into v_recipient from public.posts p where p.id = new.post_id;
  if v_recipient is null or v_recipient = v_sender then return new; end if;
  if exists (select 1 from public.user_blocks b where (b.blocker_id = v_recipient and b.blocked_id = v_sender)
      or (b.blocker_id = v_sender and b.blocked_id = v_recipient)) then return new; end if;
  -- réglages de l'utilisateur, profils existants, et pas de rafale (like / retrait / like)
  if not exists (select 1 from public.profiles r where r.id = v_recipient
      and coalesce(r.notification_settings ->> v_setting, 'true') <> 'false')
     or not exists (select 1 from public.profiles s where s.id = v_sender) then return new; end if;
  if exists (select 1 from public.notifications n where n.recipient_id = v_recipient and n.sender_id = v_sender
      and n.type = v_type and n.created_at > now() - interval '10 minutes') then return new; end if;
  insert into public.notifications (recipient_id, sender_id, type, message)
    values (v_recipient, v_sender, v_type, v_message);
  return new;
exception when others then
  -- une notification ne doit jamais faire échouer un like ou un commentaire
  raise warning 'notify_post_author: %', sqlerrm;
  return new;
end $$;
revoke all on function private.notify_post_author() from public, anon, authenticated;
drop trigger if exists zz_notify_like on public.post_likes;
create trigger zz_notify_like after insert on public.post_likes for each row execute function private.notify_post_author();
drop trigger if exists zz_notify_comment on public.comments;
create trigger zz_notify_comment after insert on public.comments for each row execute function private.notify_post_author();
