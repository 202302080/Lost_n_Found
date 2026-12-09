begin;
-- Only INSERT and UPDATE events are used by the client; recipient RLS remains in force.
do $$ begin
  if exists (select 1 from pg_catalog.pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_catalog.pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications') then
    alter publication supabase_realtime add table public.notifications (id, recipient_id, read_at);
  end if;
end $$;
commit;
