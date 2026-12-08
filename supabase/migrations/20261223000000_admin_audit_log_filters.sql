begin;

-- The audit browser needs actor, case and single-record filters, and a list of
-- the actions and entity types that actually exist. Audit rows are immutable:
-- filtering never rewrites stored action or entity values.

create index if not exists admin_audit_actor_time
  on private.admin_audit_log (actor_id, created_at desc, id desc);

-- The previous six-argument function would remain as an overload otherwise.
drop function if exists public.admin_list_audit_log(text, text, text, integer, integer, integer);

create function public.admin_list_audit_log(
  p_search text default null,
  p_action text default null,
  p_entity_type text default null,
  p_actor_id uuid default null,
  p_case_id uuid default null,
  p_entity_id uuid default null,
  p_days integer default null,
  p_limit integer default 25,
  p_offset integer default 0
)
returns table (
  id bigint,
  actor_id uuid,
  actor_first_name text,
  actor_last_name text,
  actor_email text,
  action text,
  entity_type text,
  entity_id uuid,
  case_id uuid,
  detail jsonb,
  created_at timestamptz,
  total_count bigint
)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
  v_pattern text;
  v_action text := nullif(btrim(coalesce(p_action, '')), '');
  v_entity_type text := nullif(btrim(coalesce(p_entity_type, '')), '');
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  if p_offset is null or p_offset < 0 or p_offset > 100000 then raise exception 'Invalid offset.'; end if;
  if p_limit is null or p_limit < 1 or p_limit > 100 then raise exception 'Invalid limit.'; end if;
  if p_days is not null and (p_days < 1 or p_days > 365) then raise exception 'Invalid date range.'; end if;
  if v_search is not null and char_length(v_search) > 100 then raise exception 'Search is too long.'; end if;
  v_pattern := '%' || coalesce(v_search, '') || '%';
  return query
  select
    l.id,
    l.actor_id,
    p.first_name as actor_first_name,
    p.last_name as actor_last_name,
    u.email::text as actor_email,
    l.action,
    l.entity_type,
    l.entity_id,
    l.case_id,
    l.detail,
    l.created_at,
    count(*) over () as total_count
  from private.admin_audit_log l
  left join public.profiles p on p.id = l.actor_id
  left join auth.users u on u.id = l.actor_id
  where (v_action is null or l.action = v_action)
    and (v_entity_type is null
      or l.entity_type = v_entity_type
      or (l.entity_type = 'profile' and v_entity_type in ('profile', 'user'))
      or (l.entity_type = 'user' and v_entity_type in ('profile', 'user'))
      or (l.entity_type = 'claim' and v_entity_type in ('claim', 'post_claim'))
      or (l.entity_type = 'post_claim' and v_entity_type in ('claim', 'post_claim')))
    and (p_actor_id is null or l.actor_id = p_actor_id)
    and (p_case_id is null or l.case_id = p_case_id)
    and (p_entity_id is null or l.entity_id = p_entity_id)
    and (p_days is null or l.created_at >= now() - make_interval(days => p_days))
    and (
      v_search is null
      or coalesce(p.first_name, '') ilike v_pattern
      or coalesce(p.last_name, '') ilike v_pattern
      or (coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')) ilike v_pattern
      or coalesce(u.email::text, '') ilike v_pattern
      or l.action ilike v_pattern
      or l.entity_type ilike v_pattern
      or coalesce(l.entity_id::text, '') ilike v_pattern
      or coalesce(l.case_id::text, '') ilike v_pattern
      or coalesce(l.detail::text, '') ilike v_pattern
    )
  order by l.created_at desc, l.id desc
  limit p_limit
  offset p_offset;
end;
$$;

revoke all on function public.admin_list_audit_log(text, text, text, uuid, uuid, uuid, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.admin_list_audit_log(text, text, text, uuid, uuid, uuid, integer, integer, integer) to authenticated;

create function public.admin_get_audit_filter_options()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare payload jsonb;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  select jsonb_build_object(
    'actions', coalesce((
      select jsonb_agg(jsonb_build_object('value', a.action, 'count', a.entry_count) order by a.action)
      from (
        select action, count(*)::bigint as entry_count
        from private.admin_audit_log
        group by action
      ) a
    ), '[]'::jsonb),
    'entity_types', coalesce((
      select jsonb_agg(jsonb_build_object('value', e.entity_type, 'count', e.entry_count) order by e.entity_type)
      from (
        select entity_type, count(*)::bigint as entry_count
        from private.admin_audit_log
        group by entity_type
      ) e
    ), '[]'::jsonb)
  ) into payload;
  return payload;
end;
$$;

revoke all on function public.admin_get_audit_filter_options() from public, anon, authenticated;
grant execute on function public.admin_get_audit_filter_options() to authenticated;

commit;
