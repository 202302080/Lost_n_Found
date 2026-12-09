begin;
-- Only enrolled users must present an AAL2 token. Do not expose factor details.
create function private.mfa_session_allowed() returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and (
    coalesce(auth.jwt()->>'aal', '') = 'aal2' or not exists (
      select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified'
    )
  );
$$;
revoke all on function private.mfa_session_allowed() from public, anon;
grant execute on function private.mfa_session_allowed() to authenticated;
create or replace function private.is_verified_cvsu_user()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from auth.users u
    where u.id = (select auth.uid())
      and u.email_confirmed_at is not null
      and lower(split_part(u.email, '@', 2)) = 'cvsu.edu.ph'
      and split_part(u.email, '@', 3) = ''
      and private.mfa_session_allowed()
  );
$$;
create or replace function public.get_my_sessions()
returns table (id uuid, user_agent text, created_at timestamptz, updated_at timestamptz, is_current boolean)
language sql security definer set search_path = ''
as $$
  select s.id, s.user_agent, s.created_at, s.updated_at,
    s.id::text = (auth.jwt() ->> 'session_id')
  from auth.sessions s
  where s.user_id = auth.uid() and private.mfa_session_allowed()
    and (s.not_after is null or s.not_after > now())
  order by (s.id::text = (auth.jwt() ->> 'session_id')) desc, s.updated_at desc nulls last;
$$;
create or replace function public.get_my_account_status()
returns table (restriction_level text, ends_at timestamptz)
language sql stable security definer set search_path = '' as $$
  with current_level as (
    select private.account_restriction_level((select auth.uid())) as level
  )
  select current_level.level,
    (
      select r.ends_at
      from private.account_restrictions r
      where r.user_id = (select auth.uid())
        and r.kind = current_level.level
        and r.revoked_at is null
        and r.starts_at <= now()
        and (r.ends_at is null or r.ends_at > now())
      order by r.ends_at nulls first, r.created_at desc, r.id desc
      limit 1
    ) as ends_at
  from current_level where private.mfa_session_allowed();
$$;
create or replace function public.revoke_my_session(p_session_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.mfa_session_allowed() then raise exception 'Two-factor verification is required.'; end if;
  if auth.uid() is null or p_session_id is null then raise exception 'Session not found.'; end if;
  if not exists (select 1 from auth.sessions where user_id = auth.uid() and id::text = (auth.jwt() ->> 'session_id')) then raise exception 'Current session is unavailable.'; end if;
  if p_session_id::text = (auth.jwt() ->> 'session_id') then raise exception 'Use sign out for the current session.'; end if;
  delete from auth.sessions where id = p_session_id and user_id = auth.uid();
  if not found then raise exception 'Session not found.'; end if;
end; $$;
create or replace function public.unregister_push_device(p_token text)
returns void language sql security definer set search_path = '' as $$
  delete from public.push_devices where token = p_token and user_id = auth.uid() and private.mfa_session_allowed();
$$;
-- Restrictive policies cover even permissive policy branches, including suspended users.
do $$ declare table_name text; begin
  foreach table_name in array array['profiles','posts','post_reports','post_claims','claim_messages','user_blocks','chat_reports','notifications','push_devices','claim_reopen_requests'] loop
    execute format('create policy require_mfa on public.%I as restrictive to authenticated using ((select private.mfa_session_allowed())) with check ((select private.mfa_session_allowed()))', table_name);
  end loop;
end; $$;
create policy foundit_require_mfa on storage.objects as restrictive to authenticated
  using (bucket_id not in ('avatars', 'post-images') or (select private.mfa_session_allowed()))
  with check (bucket_id not in ('avatars', 'post-images') or (select private.mfa_session_allowed()));
commit;
