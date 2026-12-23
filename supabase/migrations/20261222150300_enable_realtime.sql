do $$
declare t text;
begin
  for t in
    select c.relname from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','p')
      and c.relname in ('comments','conversation_members','notifications','follows','posts','profiles','stories','call_sessions','user_blocks','post_bookmarks')
      and not exists (select 1 from pg_publication_tables p where p.pubname='supabase_realtime' and p.schemaname='public' and p.tablename=c.relname)
  loop
    execute format('alter publication supabase_realtime add table public.%I', t);
  end loop;
end $$;
