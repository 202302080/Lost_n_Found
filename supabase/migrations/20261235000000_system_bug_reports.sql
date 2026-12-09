-- System bug reports submitted by users and triaged by administrators.
begin;

create table private.bug_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  category text not null check (category in ('ui_layout', 'notifications', 'messaging', 'posts', 'account', 'performance', 'other')),
  severity text not null default 'normal' check (severity in ('low', 'normal', 'high', 'critical')),
  title text not null check (char_length(btrim(title)) between 5 and 120),
  description text not null check (char_length(btrim(description)) between 10 and 2000),
  app_version text,
  platform text,
  device_info jsonb not null default '{}'::jsonb,
  status text not null default 'open' check (status in ('open', 'in_progress', 'resolved', 'closed')),
  resolution_note text,
  resolved_at timestamptz,
  resolved_by uuid references public.profiles(id) on delete set null,
  version integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index bug_reports_queue_idx on private.bug_reports(status, severity, created_at desc, id desc);
create index bug_reports_reporter_idx on private.bug_reports(reporter_id, created_at desc, id desc);
revoke all on private.bug_reports from public, anon, authenticated;

alter table public.notifications add column if not exists bug_report_id uuid references private.bug_reports(id) on delete cascade;
grant select (bug_report_id) on public.notifications to authenticated;
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'request_created', 'request_accepted', 'request_declined', 'request_cancelled',
  'handover_confirmed', 'handover_completed', 'message_received',
  'reopen_requested', 'reopen_accepted', 'reopen_declined',
  'report_reply', 'report_status_changed', 'moderation_case_created',
  'content_hidden', 'content_restored',
  'account_restricted', 'account_restriction_lifted', 'account_warned',
  'report_reporter_reply',
  'bug_report_created', 'bug_report_updated'
));

create function public.submit_bug_report(
  p_category text,
  p_severity text,
  p_title text,
  p_description text,
  p_app_version text default null,
  p_platform text default null,
  p_device_info jsonb default '{}'::jsonb
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  caller_id uuid := (select auth.uid());
  title_text text;
  desc_text text;
  bug_id uuid;
  recent_count integer;
  admin_id uuid;
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if private.is_account_suspended() then raise exception 'Your account is suspended.'; end if;
  if p_category not in ('ui_layout', 'notifications', 'messaging', 'posts', 'account', 'performance', 'other') then
    raise exception 'Choose a valid bug category.';
  end if;
  if coalesce(p_severity, 'normal') not in ('low', 'normal', 'high', 'critical') then
    raise exception 'Choose a valid severity level.';
  end if;
  title_text := nullif(btrim(coalesce(p_title, '')), '');
  if title_text is null or char_length(title_text) < 5 or char_length(title_text) > 120 then
    raise exception 'Enter a summary between 5 and 120 characters.';
  end if;
  desc_text := nullif(btrim(coalesce(p_description, '')), '');
  if desc_text is null or char_length(desc_text) < 10 or char_length(desc_text) > 2000 then
    raise exception 'Describe the bug in 10 to 2000 characters.';
  end if;
  select count(*) into recent_count
  from private.bug_reports
  where reporter_id = caller_id and created_at > now() - interval '24 hours';
  if recent_count >= 5 then
    raise exception 'You have reached the daily limit of 5 bug reports. Please try again later.';
  end if;
  insert into private.bug_reports (
    reporter_id, category, severity, title, description,
    app_version, platform, device_info
  ) values (
    caller_id,
    p_category,
    coalesce(p_severity, 'normal'),
    title_text,
    desc_text,
    nullif(left(btrim(coalesce(p_app_version, '')), 40), ''),
    nullif(left(btrim(coalesce(p_platform, '')), 40), ''),
    coalesce(p_device_info, '{}'::jsonb)
  ) returning id into bug_id;
  for admin_id in
    select a.user_id from private.admin_users a
    where a.revoked_at is null and a.user_id <> caller_id
  loop
    insert into public.notifications (recipient_id, bug_report_id, kind)
    values (admin_id, bug_id, 'bug_report_created');
  end loop;
  return bug_id;
end; $$;
revoke all on function public.submit_bug_report(text, text, text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.submit_bug_report(text, text, text, text, text, text, jsonb) to authenticated;

create function public.list_my_bug_reports(p_offset integer default 0)
returns table(
  id uuid,
  category text,
  severity text,
  title text,
  description text,
  status text,
  resolution_note text,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if private.is_account_suspended() then raise exception 'Your account is suspended.'; end if;
  if p_offset is null or p_offset < 0 or p_offset > 100000 then raise exception 'Invalid offset.'; end if;
  return query
  select b.id, b.category, b.severity, b.title, b.description, b.status, b.resolution_note, b.created_at, b.updated_at
  from private.bug_reports b
  where b.reporter_id = (select auth.uid())
  order by b.created_at desc, b.id desc
  limit 20 offset p_offset;
end; $$;
revoke all on function public.list_my_bug_reports(integer) from public, anon, authenticated;
grant execute on function public.list_my_bug_reports(integer) to authenticated;

create function public.admin_list_bug_reports(
  p_status text default null,
  p_severity text default null,
  p_search text default null,
  p_offset integer default 0,
  p_limit integer default 30
)
returns table(
  id uuid,
  category text,
  severity text,
  title text,
  status text,
  platform text,
  app_version text,
  reporter_id uuid,
  reporter_first_name text,
  reporter_last_name text,
  reporter_email text,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
declare
  search_term text := nullif(btrim(coalesce(p_search, '')), '');
  capped_limit integer := least(greatest(coalesce(p_limit, 30), 1), 100);
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  if p_status is not null and p_status not in ('open', 'in_progress', 'resolved', 'closed') then raise exception 'Invalid status filter.'; end if;
  if p_severity is not null and p_severity not in ('low', 'normal', 'high', 'critical') then raise exception 'Invalid severity filter.'; end if;
  if p_offset is null or p_offset < 0 or p_offset > 100000 then raise exception 'Invalid offset.'; end if;
  return query
  select
    b.id, b.category, b.severity, b.title, b.status, b.platform, b.app_version,
    b.reporter_id, p.first_name, p.last_name, u.email::text, b.created_at, b.updated_at
  from private.bug_reports b
  left join public.profiles p on p.id = b.reporter_id
  left join auth.users u on u.id = b.reporter_id
  where (p_status is null or b.status = p_status)
    and (p_severity is null or b.severity = p_severity)
    and (
      search_term is null
      or b.title ilike '%' || search_term || '%'
      or b.description ilike '%' || search_term || '%'
      or coalesce(u.email, '') ilike '%' || search_term || '%'
    )
  order by
    case b.severity when 'critical' then 0 when 'high' then 1 when 'normal' then 2 else 3 end,
    b.created_at desc, b.id desc
  limit capped_limit offset p_offset;
end; $$;
revoke all on function public.admin_list_bug_reports(text, text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.admin_list_bug_reports(text, text, text, integer, integer) to authenticated;

create function public.admin_get_bug_report(p_bug_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  b private.bug_reports%rowtype;
  reporter_row jsonb;
  audit_rows jsonb;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  select * into b from private.bug_reports where id = p_bug_id;
  if not found then raise exception 'Bug report not found.'; end if;
  select jsonb_build_object(
    'id', p.id, 'first_name', p.first_name, 'last_name', p.last_name, 'email', u.email
  ) into reporter_row
  from public.profiles p
  left join auth.users u on u.id = p.id
  where p.id = b.reporter_id;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', l.id,
    'action', l.action,
    'detail', l.detail,
    'created_at', l.created_at,
    'actor_name', coalesce(nullif(btrim(concat_ws(' ', ap.first_name, ap.last_name)), ''), au.email, 'Administrator')
  ) order by l.created_at desc, l.id desc), '[]'::jsonb)
  into audit_rows
  from private.admin_audit_log l
  left join public.profiles ap on ap.id = l.actor_id
  left join auth.users au on au.id = l.actor_id
  where l.entity_type = 'bug_report' and l.entity_id = b.id;
  return jsonb_build_object(
    'bug', to_jsonb(b),
    'reporter', reporter_row,
    'audit', audit_rows
  );
end; $$;
revoke all on function public.admin_get_bug_report(uuid) from public, anon, authenticated;
grant execute on function public.admin_get_bug_report(uuid) to authenticated;

create function public.admin_update_bug_report(
  p_bug_id uuid,
  p_expected_version integer,
  p_status text default null,
  p_severity text default null,
  p_resolution_note text default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  b private.bug_reports%rowtype;
  new_status text;
  new_severity text;
  note_text text;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  select * into b from private.bug_reports where id = p_bug_id for update;
  if not found then raise exception 'Bug report not found.'; end if;
  if p_expected_version is null or p_expected_version <> b.version then raise exception 'BUG_CONFLICT'; end if;
  new_status := coalesce(p_status, b.status);
  new_severity := coalesce(p_severity, b.severity);
  if new_status not in ('open', 'in_progress', 'resolved', 'closed') then raise exception 'Invalid status.'; end if;
  if new_severity not in ('low', 'normal', 'high', 'critical') then raise exception 'Invalid severity.'; end if;
  note_text := case when p_resolution_note is null then b.resolution_note else nullif(btrim(p_resolution_note), '') end;
  if note_text is not null and char_length(note_text) > 1000 then raise exception 'Keep the resolution note under 1000 characters.'; end if;
  update private.bug_reports
  set status = new_status,
      severity = new_severity,
      resolution_note = note_text,
      resolved_at = case when new_status in ('resolved', 'closed') then coalesce(b.resolved_at, now()) else null end,
      resolved_by = case when new_status in ('resolved', 'closed') then coalesce(b.resolved_by, (select auth.uid())) else null end,
      version = b.version + 1,
      updated_at = now()
  where id = b.id;
  insert into private.admin_audit_log (actor_id, action, entity_type, entity_id, detail)
  values ((select auth.uid()), 'bug_report_updated', 'bug_report', b.id, jsonb_build_object(
    'from_status', b.status, 'to_status', new_status,
    'from_severity', b.severity, 'to_severity', new_severity,
    'resolution_note', note_text
  ));
  if new_status is distinct from b.status or (note_text is distinct from b.resolution_note and note_text is not null) then
    insert into public.notifications (recipient_id, bug_report_id, kind)
    values (b.reporter_id, b.id, 'bug_report_updated');
  end if;
  return public.admin_get_bug_report(b.id);
end; $$;
revoke all on function public.admin_update_bug_report(uuid, integer, text, text, text) from public, anon, authenticated;
grant execute on function public.admin_update_bug_report(uuid, integer, text, text, text) to authenticated;

commit;
