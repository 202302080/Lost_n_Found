begin;

-- Administrator account directory. Accounts are searchable and readable only
-- through these security-definer RPCs; private administrator tables and
-- auth.users stay closed to the client.
create function public.admin_search_users(
  p_query text default null,
  p_filter text default null,
  p_offset integer default 0,
  p_limit integer default 25
)
returns table(
  id uuid, first_name text, last_name text, email text, created_at timestamptz,
  is_admin boolean, restriction_level text, verified boolean, total_count integer
)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_query text := nullif(btrim(coalesce(p_query, '')), '');
  v_filter text := coalesce(nullif(btrim(coalesce(p_filter, '')), ''), 'all');
  v_pattern text;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  if p_offset is null or p_offset < 0 or p_offset > 100000 then raise exception 'Invalid offset.'; end if;
  if p_limit is null or p_limit < 1 or p_limit > 100 then raise exception 'Invalid limit.'; end if;
  if v_filter not in ('all', 'admins', 'restricted', 'suspended', 'unverified') then raise exception 'Invalid filter.'; end if;
  if v_query is not null and char_length(v_query) > 100 then raise exception 'Search is too long.'; end if;
  v_pattern := '%' || coalesce(v_query, '') || '%';
  return query
  select p.id, p.first_name, p.last_name, u.email::text, p.created_at,
    exists (select 1 from private.admin_users a where a.user_id = p.id and a.revoked_at is null),
    private.account_restriction_level(p.id),
    coalesce(u.email_confirmed_at is not null
      and lower(split_part(u.email, '@', 2)) = 'cvsu.edu.ph'
      and split_part(u.email, '@', 3) = '', false),
    count(*) over()::integer
  from public.profiles p
  join auth.users u on u.id = p.id
  where (v_query is null
      or p.first_name ilike v_pattern
      or p.last_name ilike v_pattern
      or (p.first_name || ' ' || p.last_name) ilike v_pattern
      or (p.last_name || ' ' || p.first_name) ilike v_pattern
      or u.email ilike v_pattern)
    and (
      v_filter = 'all'
      or (v_filter = 'admins' and exists (select 1 from private.admin_users a where a.user_id = p.id and a.revoked_at is null))
      or (v_filter = 'restricted' and private.account_restriction_level(p.id) <> 'none')
      or (v_filter = 'suspended' and private.account_restriction_level(p.id) = 'suspended')
      or (v_filter = 'unverified' and not coalesce(u.email_confirmed_at is not null
        and lower(split_part(u.email, '@', 2)) = 'cvsu.edu.ph'
        and split_part(u.email, '@', 3) = '', false))
    )
  order by p.created_at desc, p.id desc
  limit p_limit offset p_offset;
end; $$;
revoke all on function public.admin_search_users(text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.admin_search_users(text, text, integer, integer) to authenticated;

create function public.admin_get_user(p_user_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare payload jsonb;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  if p_user_id is null or not exists (select 1 from public.profiles where id = p_user_id) then raise exception 'Account not found.'; end if;
  select jsonb_build_object(
    'profile', jsonb_build_object(
      'id', p.id, 'first_name', p.first_name, 'last_name', p.last_name,
      'avatar_path', p.avatar_path, 'created_at', p.created_at, 'updated_at', p.updated_at
    ),
    'account', jsonb_build_object(
      'email', u.email, 'email_confirmed_at', u.email_confirmed_at, 'created_at', u.created_at
    ),
    'verified', coalesce(u.email_confirmed_at is not null
      and lower(split_part(u.email, '@', 2)) = 'cvsu.edu.ph'
      and split_part(u.email, '@', 3) = '', false),
    'admin', jsonb_build_object(
      'active', coalesce((select a.revoked_at is null from private.admin_users a where a.user_id = p.id), false),
      'granted_at', (select a.granted_at from private.admin_users a where a.user_id = p.id),
      'granted_by', (select a.granted_by from private.admin_users a where a.user_id = p.id),
      'granted_by_name', (select coalesce(nullif(btrim(coalesce(gp.first_name, '') || ' ' || coalesce(gp.last_name, '')), ''), 'Administrator') from private.admin_users a left join public.profiles gp on gp.id = a.granted_by where a.user_id = p.id),
      'revoked_at', (select a.revoked_at from private.admin_users a where a.user_id = p.id),
      'revoked_by', (select a.revoked_by from private.admin_users a where a.user_id = p.id)
    ),
    'restriction_level', private.account_restriction_level(p.id),
    'counts', jsonb_build_object(
      'posts', (select count(*)::integer from public.posts where user_id = p.id),
      'hidden_posts', (select count(*)::integer from public.posts where user_id = p.id and hidden_at is not null),
      'requests_sent', (select count(*)::integer from public.post_claims where requester_id = p.id),
      'requests_received', (select count(*)::integer from public.post_claims where poster_id = p.id),
      'reports_submitted', (select count(*)::integer from private.moderation_cases where reporter_id = p.id),
      'reports_received', (select count(*)::integer from private.moderation_cases where reported_user_id = p.id),
      'sessions', (select count(*)::integer from auth.sessions s where s.user_id = p.id and (s.not_after is null or s.not_after > now()))
    ),
    'restrictions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'kind', r.kind, 'reason', r.reason, 'starts_at', r.starts_at,
        'ends_at', r.ends_at, 'revoked_at', r.revoked_at, 'created_at', r.created_at
      ) order by r.created_at desc, r.id desc)
      from (select * from private.account_restrictions where user_id = p.id order by created_at desc, id desc limit 50) r
    ), '[]'::jsonb),
    'recent_posts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', rp.id, 'type', rp.type, 'item', rp.item, 'status', rp.status,
        'hidden_at', rp.hidden_at, 'created_at', rp.created_at
      ) order by rp.created_at desc, rp.id desc)
      from (select * from public.posts where user_id = p.id order by created_at desc, id desc limit 5) rp
    ), '[]'::jsonb),
    'recent_reports', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', q.id, 'source_kind', q.source_kind, 'status', q.status, 'priority', q.priority,
        'subject', q.subject, 'reason', q.reason, 'created_at', q.created_at,
        'role', case when q.reported_user_id = p.id then 'reported' else 'reporter' end
      ) order by q.created_at desc, q.id desc)
      from (select * from private.v_moderation_queue where reporter_id = p.id or reported_user_id = p.id order by created_at desc, id desc limit 5) q
    ), '[]'::jsonb),
    'sessions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'user_agent', s.user_agent, 'created_at', s.created_at,
        'updated_at', s.updated_at, 'not_after', s.not_after
      ) order by s.updated_at desc nulls last, s.created_at desc)
      from (select * from auth.sessions where user_id = p.id and (not_after is null or not_after > now()) order by updated_at desc nulls last, created_at desc limit 5) s
    ), '[]'::jsonb),
    'audit', coalesce((
      select jsonb_agg(jsonb_build_object(
        'action', a.action,
        'actor_name', coalesce(nullif(btrim(coalesce(ap.first_name, '') || ' ' || coalesce(ap.last_name, '')), ''), 'Administrator'),
        'detail', a.detail, 'case_id', a.case_id, 'created_at', a.created_at
      ) order by a.created_at desc, a.id desc)
      from (
        select * from private.admin_audit_log a
        where (a.entity_type = 'profile' and a.entity_id = p.id)
          or (a.case_id in (select c.id from private.moderation_cases c where c.reporter_id = p.id or c.reported_user_id = p.id))
        order by a.created_at desc, a.id desc limit 30
      ) a
      left join public.profiles ap on ap.id = a.actor_id
    ), '[]'::jsonb)
  ) into payload
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.id = p_user_id;
  return payload;
end; $$;
revoke all on function public.admin_get_user(uuid) from public, anon, authenticated;
grant execute on function public.admin_get_user(uuid) to authenticated;

create function public.admin_grant_role(p_user_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_email text;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  select u.email into v_email
  from auth.users u join public.profiles p on p.id = u.id
  where u.id = p_user_id;
  if not found then raise exception 'Account not found.'; end if;
  if not exists (
    select 1 from auth.users u
    where u.id = p_user_id
      and u.email_confirmed_at is not null
      and lower(split_part(u.email, '@', 2)) = 'cvsu.edu.ph'
      and split_part(u.email, '@', 3) = ''
  ) then raise exception 'Only a confirmed @cvsu.edu.ph account can be an administrator.'; end if;
  if private.account_restriction_level(p_user_id) = 'suspended' then raise exception 'A suspended account cannot be an administrator.'; end if;
  if exists (select 1 from private.admin_users where user_id = p_user_id and revoked_at is null) then raise exception 'This account is already an administrator.'; end if;
  insert into private.admin_users (user_id, granted_by, granted_at, revoked_at, revoked_by)
  values (p_user_id, (select auth.uid()), now(), null, null)
  on conflict (user_id) do update
    set granted_by = excluded.granted_by, granted_at = excluded.granted_at, revoked_at = null, revoked_by = null;
  insert into private.admin_audit_log (actor_id, action, entity_type, entity_id, detail)
  values ((select auth.uid()), 'admin_granted', 'profile', p_user_id, jsonb_build_object('email', v_email));
end; $$;
revoke all on function public.admin_grant_role(uuid) from public, anon, authenticated;
grant execute on function public.admin_grant_role(uuid) to authenticated;

create function public.admin_revoke_role(p_user_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_email text;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  if p_user_id is null or p_user_id = (select auth.uid()) then raise exception 'You cannot revoke your own administrator access.'; end if;
  lock table private.admin_users in share row exclusive mode;
  select u.email into v_email
  from auth.users u join public.profiles p on p.id = u.id
  where u.id = p_user_id;
  if not found then raise exception 'Account not found.'; end if;
  if not exists (select 1 from private.admin_users where user_id = p_user_id and revoked_at is null) then raise exception 'This account is not an administrator.'; end if;
  if (select count(*) from private.admin_users where revoked_at is null) <= 1 then raise exception 'At least one administrator must remain.'; end if;
  update private.admin_users set revoked_at = now(), revoked_by = (select auth.uid()) where user_id = p_user_id;
  insert into private.admin_audit_log (actor_id, action, entity_type, entity_id, detail)
  values ((select auth.uid()), 'admin_revoked', 'profile', p_user_id, jsonb_build_object('email', v_email));
end; $$;
revoke all on function public.admin_revoke_role(uuid) from public, anon, authenticated;
grant execute on function public.admin_revoke_role(uuid) to authenticated;

commit;
