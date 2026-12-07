begin;

create index if not exists admin_audit_log_action_created_idx
  on private.admin_audit_log (action, created_at desc, id desc);

create or replace function public.admin_list_audit_log(
  p_search text default null,
  p_action text default null,
  p_entity_type text default null,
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
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_search text := nullif(btrim(p_search), '');
  v_action text := nullif(btrim(p_action), '');
  v_entity_type text := nullif(btrim(p_entity_type), '');
  v_days integer := case when p_days is not null and p_days > 0 then least(p_days, 365) else null end;
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  if not private.is_admin() then
    raise exception 'Admin access required.';
  end if;

  return query
  with filtered as (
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
      l.created_at
    from private.admin_audit_log l
    left join public.profiles p on p.id = l.actor_id
    left join auth.users u on u.id = l.actor_id
    where (v_action is null or l.action = v_action)
      and (v_entity_type is null or l.entity_type = v_entity_type)
      and (v_days is null or l.created_at >= now() - make_interval(days => v_days))
      and (
        v_search is null
        or coalesce(p.first_name, '') ilike '%' || v_search || '%'
        or coalesce(p.last_name, '') ilike '%' || v_search || '%'
        or coalesce(u.email::text, '') ilike '%' || v_search || '%'
        or l.action ilike '%' || v_search || '%'
        or l.entity_type ilike '%' || v_search || '%'
        or coalesce(l.entity_id::text, '') ilike '%' || v_search || '%'
        or coalesce(l.case_id::text, '') ilike '%' || v_search || '%'
        or coalesce(l.detail::text, '') ilike '%' || v_search || '%'
      )
  )
  select
    f.id,
    f.actor_id,
    f.actor_first_name,
    f.actor_last_name,
    f.actor_email,
    f.action,
    f.entity_type,
    f.entity_id,
    f.case_id,
    f.detail,
    f.created_at,
    count(*) over () as total_count
  from filtered f
  order by f.created_at desc, f.id desc
  limit v_limit
  offset v_offset;
end;
$$;

revoke all on function public.admin_list_audit_log(text, text, text, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.admin_list_audit_log(text, text, text, integer, integer, integer) to authenticated;

commit;
