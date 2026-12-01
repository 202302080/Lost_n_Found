-- Expose only the caller's own session metadata, without IP addresses or tokens.
create or replace function public.get_my_sessions()
returns table (id uuid, user_agent text, created_at timestamptz, updated_at timestamptz, is_current boolean)
language sql security definer set search_path = ''
as $$
  select s.id, s.user_agent, s.created_at, s.updated_at,
    s.id::text = (auth.jwt() ->> 'session_id')
  from auth.sessions s
  where s.user_id = auth.uid()
    and (s.not_after is null or s.not_after > now())
  order by (s.id::text = (auth.jwt() ->> 'session_id')) desc, s.updated_at desc nulls last;
$$;
revoke all on function public.get_my_sessions() from public, anon;
grant execute on function public.get_my_sessions() to authenticated;
