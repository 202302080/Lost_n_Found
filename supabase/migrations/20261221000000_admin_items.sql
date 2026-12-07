begin;

-- Administrator item and request directory. Posts, requests and their
-- participants are browsable only through these security-definer RPCs.
-- Initial responses are visible for moderation; claim message bodies stay
-- private. Hiding reuses the existing evidence, audit and notification paths.

create index posts_hidden_feed_idx on public.posts (created_at desc, id desc)
  where hidden_at is not null;

create function public.admin_list_items(
  p_query text default null,
  p_type text default null,
  p_status text default null,
  p_hidden boolean default null,
  p_reported boolean default null,
  p_from timestamptz default null,
  p_offset integer default 0,
  p_limit integer default 25
)
returns table(
  id uuid, user_id uuid, owner_name text, type text, item text, status text,
  hidden_at timestamptz, created_at timestamptz, report_count integer,
  claim_count integer, total_count integer
)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_query text := nullif(btrim(coalesce(p_query, '')), '');
  v_pattern text;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  if p_offset is null or p_offset < 0 or p_offset > 100000 then raise exception 'Invalid offset.'; end if;
  if p_limit is null or p_limit < 1 or p_limit > 100 then raise exception 'Invalid limit.'; end if;
  if p_type is not null and p_type not in ('lost', 'found') then raise exception 'Invalid type.'; end if;
  if p_status is not null and p_status not in ('active', 'returned') then raise exception 'Invalid status.'; end if;
  if v_query is not null and char_length(v_query) > 100 then raise exception 'Search is too long.'; end if;
  v_pattern := '%' || coalesce(v_query, '') || '%';
  return query
  select p.id, p.user_id,
    coalesce(nullif(btrim(coalesce(pr.first_name, '') || ' ' || coalesce(pr.last_name, '')), ''), 'CVSU user'),
    p.type, p.item, p.status, p.hidden_at, p.created_at,
    (select count(distinct c.id)::integer from private.moderation_cases c
      where c.post_id = p.id
        or c.claim_id in (select cl.id from public.post_claims cl where cl.post_id = p.id)),
    (select count(*)::integer from public.post_claims cl where cl.post_id = p.id),
    count(*) over()::integer
  from public.posts p
  join public.profiles pr on pr.id = p.user_id
  left join auth.users u on u.id = p.user_id
  where (v_query is null
      or p.item ilike v_pattern
      or p.description ilike v_pattern
      or pr.first_name ilike v_pattern
      or pr.last_name ilike v_pattern
      or (pr.first_name || ' ' || pr.last_name) ilike v_pattern
      or (pr.last_name || ' ' || pr.first_name) ilike v_pattern
      or u.email ilike v_pattern)
    and (p_type is null or p.type = p_type)
    and (p_status is null or p.status = p_status)
    and (p_hidden is null or (p.hidden_at is not null) = p_hidden)
    and (p_reported is null or (
      exists (
        select 1 from private.moderation_cases c
        where c.post_id = p.id
          or c.claim_id in (select cl.id from public.post_claims cl where cl.post_id = p.id)
      )
    ) = p_reported)
    and (p_from is null or p.created_at >= p_from)
  order by p.created_at desc, p.id desc
  limit p_limit offset p_offset;
end; $$;
revoke all on function public.admin_list_items(text, text, text, boolean, boolean, timestamptz, integer, integer) from public, anon, authenticated;
grant execute on function public.admin_list_items(text, text, text, boolean, boolean, timestamptz, integer, integer) to authenticated;

create function public.admin_get_item(p_post_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare payload jsonb;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  if p_post_id is null then raise exception 'Item not found.'; end if;
  select jsonb_build_object(
    'post', jsonb_build_object(
      'id', p.id, 'user_id', p.user_id, 'type', p.type, 'item', p.item,
      'description', p.description, 'location', p.location, 'status', p.status,
      'image_paths', to_jsonb(coalesce(p.image_paths, '{}'::text[])),
      'latitude', p.latitude, 'longitude', p.longitude,
      'hidden_at', p.hidden_at, 'hidden_reason', p.hidden_reason,
      'created_at', p.created_at, 'updated_at', p.updated_at
    ),
    'owner', jsonb_build_object(
      'id', pr.id, 'first_name', pr.first_name, 'last_name', pr.last_name,
      'avatar_path', pr.avatar_path,
      'restriction_level', private.account_restriction_level(pr.id),
      'verified', coalesce(u.email_confirmed_at is not null
        and lower(split_part(u.email, '@', 2)) = 'cvsu.edu.ph'
        and split_part(u.email, '@', 3) = '', false)
    ),
    'counts', jsonb_build_object(
      'requests', (select count(*)::integer from public.post_claims cl where cl.post_id = p.id),
      'reports', (select count(distinct c.id)::integer from private.moderation_cases c
        where c.post_id = p.id
          or c.claim_id in (select cl.id from public.post_claims cl where cl.post_id = p.id)),
      'messages', (select count(*)::integer from public.claim_messages m
        join public.post_claims cl on cl.id = m.claim_id where cl.post_id = p.id)
    ),
    'requests', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', rcl.id, 'status', rcl.status,
        'requester_id', rcl.requester_id,
        'requester_name', coalesce(nullif(btrim(coalesce(rp.first_name, '') || ' ' || coalesce(rp.last_name, '')), ''), 'CVSU user'),
        'details_hidden_at', rcl.details_hidden_at,
        'created_at', rcl.created_at, 'updated_at', rcl.updated_at,
        'message_count', (select count(*)::integer from public.claim_messages m where m.claim_id = rcl.id),
        'report_count', (select count(*)::integer from private.moderation_cases rc where rc.claim_id = rcl.id)
      ) order by rcl.created_at desc, rcl.id desc)
      from (select * from public.post_claims where post_id = p.id order by created_at desc, id desc limit 50) rcl
      left join public.profiles rp on rp.id = rcl.requester_id
    ), '[]'::jsonb),
    'cases', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', q.id, 'source_kind', q.source_kind, 'status', q.status, 'priority', q.priority,
        'reason', q.reason, 'reporter_name', q.reporter_name, 'created_at', q.created_at
      ) order by q.created_at desc, q.id desc)
      from private.v_moderation_queue q
      where q.post_id = p.id
        or q.claim_id in (select cl.id from public.post_claims cl where cl.post_id = p.id)
    ), '[]'::jsonb),
    'audit', coalesce((
      select jsonb_agg(jsonb_build_object(
        'action', a.action,
        'actor_name', coalesce(nullif(btrim(coalesce(aa.first_name, '') || ' ' || coalesce(aa.last_name, '')), ''), 'Administrator'),
        'detail', a.detail, 'case_id', a.case_id, 'created_at', a.created_at
      ) order by a.created_at desc, a.id desc)
      from (
        select * from private.admin_audit_log lg
        where (lg.entity_type = 'post' and lg.entity_id = p.id)
          or lg.case_id in (
            select mc.id from private.moderation_cases mc
            where mc.post_id = p.id
              or mc.claim_id in (select cl.id from public.post_claims cl where cl.post_id = p.id)
          )
        order by lg.created_at desc, lg.id desc limit 30
      ) a
      left join public.profiles aa on aa.id = a.actor_id
    ), '[]'::jsonb)
  ) into payload
  from public.posts p
  join public.profiles pr on pr.id = p.user_id
  left join auth.users u on u.id = p.user_id
  where p.id = p_post_id;
  if payload is null then raise exception 'Item not found.'; end if;
  return payload;
end; $$;
revoke all on function public.admin_get_item(uuid) from public, anon, authenticated;
grant execute on function public.admin_get_item(uuid) to authenticated;

create function public.admin_get_item_contact(p_post_id uuid)
returns table(post_contact text, post_messenger text, owner_email text)
language plpgsql security definer set search_path = '' as $$
declare p public.posts%rowtype;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  select * into p from public.posts where id = p_post_id;
  if not found then raise exception 'Item not found.'; end if;
  insert into private.admin_audit_log (actor_id, action, entity_type, entity_id, detail)
  values ((select auth.uid()), 'item_contact_viewed', 'post', p.id, jsonb_build_object('reason', 'Administrator viewed item contact details'));
  return query
  select p.contact, p.messenger, (select u.email from auth.users u where u.id = p.user_id);
end; $$;
revoke all on function public.admin_get_item_contact(uuid) from public, anon, authenticated;
grant execute on function public.admin_get_item_contact(uuid) to authenticated;

create function public.admin_hide_item(p_post_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare p public.posts%rowtype; reason_text text; evidence_id uuid;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  select * into p from public.posts where id = p_post_id for update;
  if not found then raise exception 'Item not found.'; end if;
  reason_text := nullif(btrim(coalesce(p_reason, '')), '');
  if reason_text is null or char_length(reason_text) < 5 or char_length(reason_text) > 1000 then raise exception 'Enter a reason between 5 and 1000 characters.'; end if;
  if p.hidden_at is not null then raise exception 'This item is already hidden.'; end if;
  insert into private.moderation_evidence (case_id, content_kind, content_id, snapshot)
  values (null, 'post', p.id, jsonb_build_object(
    'item', p.item, 'description', p.description, 'type', p.type, 'status', p.status,
    'image_paths', p.image_paths, 'location', p.location
  )) returning id into evidence_id;
  update public.posts
  set hidden_at = now(), hidden_by = (select auth.uid()), hidden_reason = reason_text
  where id = p.id;
  insert into private.admin_audit_log (actor_id, action, entity_type, entity_id, detail)
  values ((select auth.uid()), 'content_hidden', 'post', p.id, jsonb_build_object('reason', reason_text, 'evidence_id', evidence_id));
end; $$;
revoke all on function public.admin_hide_item(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_hide_item(uuid, text) to authenticated;

create function public.admin_restore_item(p_post_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare p public.posts%rowtype; ev private.moderation_evidence%rowtype; reason_text text;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  select * into p from public.posts where id = p_post_id for update;
  if not found then raise exception 'Item not found.'; end if;
  reason_text := nullif(btrim(coalesce(p_reason, '')), '');
  if reason_text is null or char_length(reason_text) < 5 or char_length(reason_text) > 1000 then raise exception 'Enter a reason between 5 and 1000 characters.'; end if;
  if p.hidden_at is null then raise exception 'This item is not hidden.'; end if;
  select * into ev from private.moderation_evidence
  where content_kind = 'post' and content_id = p.id and restored_at is null
  order by created_at desc, id desc limit 1 for update;
  if not found then raise exception 'There is no hidden content to restore.'; end if;
  update public.posts set hidden_at = null, hidden_by = null, hidden_reason = null where id = p.id;
  update private.moderation_evidence set restored_at = now(), restored_by = (select auth.uid()) where id = ev.id;
  insert into private.admin_audit_log (actor_id, action, entity_type, entity_id, case_id, detail)
  values ((select auth.uid()), 'content_restored', 'post', p.id, ev.case_id, jsonb_build_object('reason', reason_text, 'evidence_id', ev.id));
end; $$;
revoke all on function public.admin_restore_item(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_restore_item(uuid, text) to authenticated;

create function public.admin_list_claims(
  p_query text default null,
  p_status text default null,
  p_hidden boolean default null,
  p_reported boolean default null,
  p_from timestamptz default null,
  p_offset integer default 0,
  p_limit integer default 25
)
returns table(
  id uuid, post_id uuid, post_item text, post_type text, status text,
  poster_id uuid, poster_name text, requester_id uuid, requester_name text,
  details_hidden_at timestamptz, created_at timestamptz, updated_at timestamptz,
  report_count integer, message_count integer, total_count integer
)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_query text := nullif(btrim(coalesce(p_query, '')), '');
  v_pattern text;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  if p_offset is null or p_offset < 0 or p_offset > 100000 then raise exception 'Invalid offset.'; end if;
  if p_limit is null or p_limit < 1 or p_limit > 100 then raise exception 'Invalid limit.'; end if;
  if p_status is not null and p_status not in ('pending', 'accepted', 'completed', 'rejected', 'cancelled') then raise exception 'Invalid status.'; end if;
  if v_query is not null and char_length(v_query) > 100 then raise exception 'Search is too long.'; end if;
  v_pattern := '%' || coalesce(v_query, '') || '%';
  return query
  select c.id, c.post_id, p.item, p.type, c.status,
    c.poster_id,
    coalesce(nullif(btrim(coalesce(pp.first_name, '') || ' ' || coalesce(pp.last_name, '')), ''), 'CVSU user'),
    c.requester_id,
    coalesce(nullif(btrim(coalesce(rp.first_name, '') || ' ' || coalesce(rp.last_name, '')), ''), 'CVSU user'),
    c.details_hidden_at, c.created_at, c.updated_at,
    (select count(*)::integer from private.moderation_cases mc where mc.claim_id = c.id),
    (select count(*)::integer from public.claim_messages m where m.claim_id = c.id),
    count(*) over()::integer
  from public.post_claims c
  join public.posts p on p.id = c.post_id
  join public.profiles pp on pp.id = c.poster_id
  join public.profiles rp on rp.id = c.requester_id
  left join auth.users pu on pu.id = c.poster_id
  left join auth.users ru on ru.id = c.requester_id
  where (v_query is null
      or p.item ilike v_pattern
      or p.description ilike v_pattern
      or pp.first_name ilike v_pattern
      or pp.last_name ilike v_pattern
      or (pp.first_name || ' ' || pp.last_name) ilike v_pattern
      or rp.first_name ilike v_pattern
      or rp.last_name ilike v_pattern
      or (rp.first_name || ' ' || rp.last_name) ilike v_pattern
      or pu.email ilike v_pattern
      or ru.email ilike v_pattern)
    and (p_status is null or c.status = p_status)
    and (p_hidden is null or (c.details_hidden_at is not null) = p_hidden)
    and (p_reported is null or (
      exists (select 1 from private.moderation_cases mc where mc.claim_id = c.id)
    ) = p_reported)
    and (p_from is null or c.created_at >= p_from)
  order by c.created_at desc, c.id desc
  limit p_limit offset p_offset;
end; $$;
revoke all on function public.admin_list_claims(text, text, boolean, boolean, timestamptz, integer, integer) from public, anon, authenticated;
grant execute on function public.admin_list_claims(text, text, boolean, boolean, timestamptz, integer, integer) to authenticated;

create function public.admin_get_claim(p_claim_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare payload jsonb;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  if p_claim_id is null then raise exception 'Request not found.'; end if;
  select jsonb_build_object(
    'claim', jsonb_build_object(
      'id', c.id, 'status', c.status, 'details', c.details,
      'details_hidden_at', c.details_hidden_at, 'details_hidden_reason', c.details_hidden_reason,
      'hidden_original_details', (
        select e.snapshot->>'details' from private.moderation_evidence e
        where e.content_kind = 'claim_details' and e.content_id = c.id and e.restored_at is null
        order by e.created_at desc, e.id desc limit 1
      ),
      'created_at', c.created_at, 'updated_at', c.updated_at,
      'poster_confirmed_at', c.poster_confirmed_at, 'requester_confirmed_at', c.requester_confirmed_at,
      'message_count', (select count(*)::integer from public.claim_messages m where m.claim_id = c.id),
      'last_message_at', (select max(m.created_at) from public.claim_messages m where m.claim_id = c.id)
    ),
    'post', jsonb_build_object(
      'id', p.id, 'item', p.item, 'type', p.type, 'status', p.status,
      'hidden_at', p.hidden_at, 'created_at', p.created_at
    ),
    'poster', jsonb_build_object(
      'id', pp.id, 'first_name', pp.first_name, 'last_name', pp.last_name,
      'avatar_path', pp.avatar_path,
      'restriction_level', private.account_restriction_level(pp.id),
      'verified', coalesce(pu.email_confirmed_at is not null
        and lower(split_part(pu.email, '@', 2)) = 'cvsu.edu.ph'
        and split_part(pu.email, '@', 3) = '', false)
    ),
    'requester', jsonb_build_object(
      'id', rp.id, 'first_name', rp.first_name, 'last_name', rp.last_name,
      'avatar_path', rp.avatar_path,
      'restriction_level', private.account_restriction_level(rp.id),
      'verified', coalesce(ru.email_confirmed_at is not null
        and lower(split_part(ru.email, '@', 2)) = 'cvsu.edu.ph'
        and split_part(ru.email, '@', 3) = '', false)
    ),
    'handover', jsonb_build_object(
      'has_code', h.claim_id is not null,
      'created_at', h.created_at, 'expires_at', h.expires_at, 'verified_at', h.verified_at
    ),
    'cases', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', q.id, 'source_kind', q.source_kind, 'status', q.status, 'priority', q.priority,
        'reason', q.reason, 'reporter_name', q.reporter_name, 'created_at', q.created_at
      ) order by q.created_at desc, q.id desc)
      from private.v_moderation_queue q
      where q.claim_id = c.id
    ), '[]'::jsonb),
    'audit', coalesce((
      select jsonb_agg(jsonb_build_object(
        'action', a.action,
        'actor_name', coalesce(nullif(btrim(coalesce(aa.first_name, '') || ' ' || coalesce(aa.last_name, '')), ''), 'Administrator'),
        'detail', a.detail, 'case_id', a.case_id, 'created_at', a.created_at
      ) order by a.created_at desc, a.id desc)
      from (
        select * from private.admin_audit_log lg
        where (lg.entity_type = 'claim' and lg.entity_id = c.id)
          or lg.case_id in (select mc.id from private.moderation_cases mc where mc.claim_id = c.id)
        order by lg.created_at desc, lg.id desc limit 30
      ) a
      left join public.profiles aa on aa.id = a.actor_id
    ), '[]'::jsonb)
  ) into payload
  from public.post_claims c
  join public.posts p on p.id = c.post_id
  join public.profiles pp on pp.id = c.poster_id
  join public.profiles rp on rp.id = c.requester_id
  left join auth.users pu on pu.id = c.poster_id
  left join auth.users ru on ru.id = c.requester_id
  left join private.handover_codes h on h.claim_id = c.id
  where c.id = p_claim_id;
  if payload is null then raise exception 'Request not found.'; end if;
  return payload;
end; $$;
revoke all on function public.admin_get_claim(uuid) from public, anon, authenticated;
grant execute on function public.admin_get_claim(uuid) to authenticated;

create function public.admin_hide_claim_response(p_claim_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.post_claims%rowtype; reason_text text; evidence_id uuid;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  select * into c from public.post_claims where id = p_claim_id for update;
  if not found then raise exception 'Request not found.'; end if;
  reason_text := nullif(btrim(coalesce(p_reason, '')), '');
  if reason_text is null or char_length(reason_text) < 5 or char_length(reason_text) > 1000 then raise exception 'Enter a reason between 5 and 1000 characters.'; end if;
  if c.details_hidden_at is not null then raise exception 'This response is already hidden.'; end if;
  insert into private.moderation_evidence (case_id, content_kind, content_id, snapshot)
  values (null, 'claim_details', c.id, jsonb_build_object(
    'details', c.details, 'requester_id', c.requester_id, 'created_at', c.created_at
  )) returning id into evidence_id;
  update public.post_claims
  set details = '[Content hidden by an administrator]',
      details_hidden_at = now(), details_hidden_by = (select auth.uid()), details_hidden_reason = reason_text
  where id = c.id;
  insert into private.admin_audit_log (actor_id, action, entity_type, entity_id, detail)
  values ((select auth.uid()), 'content_hidden', 'claim', c.id, jsonb_build_object('reason', reason_text, 'evidence_id', evidence_id));
end; $$;
revoke all on function public.admin_hide_claim_response(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_hide_claim_response(uuid, text) to authenticated;

create function public.admin_restore_claim_response(p_claim_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.post_claims%rowtype; ev private.moderation_evidence%rowtype; reason_text text;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  select * into c from public.post_claims where id = p_claim_id for update;
  if not found then raise exception 'Request not found.'; end if;
  reason_text := nullif(btrim(coalesce(p_reason, '')), '');
  if reason_text is null or char_length(reason_text) < 5 or char_length(reason_text) > 1000 then raise exception 'Enter a reason between 5 and 1000 characters.'; end if;
  if c.details_hidden_at is null then raise exception 'This response is not hidden.'; end if;
  select * into ev from private.moderation_evidence
  where content_kind = 'claim_details' and content_id = c.id and restored_at is null
  order by created_at desc, id desc limit 1 for update;
  if not found then raise exception 'There is no hidden content to restore.'; end if;
  update public.post_claims
  set details = coalesce(ev.snapshot->>'details', details),
      details_hidden_at = null, details_hidden_by = null, details_hidden_reason = null
  where id = c.id;
  update private.moderation_evidence set restored_at = now(), restored_by = (select auth.uid()) where id = ev.id;
  insert into private.admin_audit_log (actor_id, action, entity_type, entity_id, case_id, detail)
  values ((select auth.uid()), 'content_restored', 'claim', c.id, ev.case_id, jsonb_build_object('reason', reason_text, 'evidence_id', ev.id));
end; $$;
revoke all on function public.admin_restore_claim_response(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_restore_claim_response(uuid, text) to authenticated;

-- Allow the report case screen and the item screens to restore content that
-- the other screen hid. Evidence is matched by the content it protects, not
-- only by the case that originally captured it.
create or replace function public.admin_restore_content(p_case_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare c private.moderation_cases%rowtype; cr public.chat_reports%rowtype; ev private.moderation_evidence%rowtype; reason_text text; target_kind text; target_id uuid;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  select * into c from private.moderation_cases where id = p_case_id for update;
  if not found then raise exception 'Case not found.'; end if;
  reason_text := nullif(btrim(coalesce(p_reason, '')), '');
  if reason_text is null or char_length(reason_text) < 5 or char_length(reason_text) > 1000 then raise exception 'Enter a reason between 5 and 1000 characters.'; end if;
  if c.source_kind = 'post_report' then
    target_kind := 'post'; target_id := c.post_id;
  elsif c.source_kind = 'chat_report' then
    select * into cr from public.chat_reports where id = c.chat_report_id;
    if not found then raise exception 'The reported content is no longer available.'; end if;
    if cr.content_kind = 'message' and cr.message_id is not null then
      target_kind := 'claim_message'; target_id := cr.message_id;
    else
      target_kind := 'claim_details'; target_id := cr.claim_id;
    end if;
  else
    raise exception 'There is no hidden content to restore.';
  end if;
  if target_id is null then raise exception 'There is no hidden content to restore.'; end if;
  select * into ev from private.moderation_evidence
  where content_kind = target_kind and content_id = target_id and restored_at is null
  order by created_at desc, id desc limit 1 for update;
  if not found then raise exception 'There is no hidden content to restore.'; end if;
  if ev.content_kind = 'post' then
    update public.posts set hidden_at = null, hidden_by = null, hidden_reason = null where id = ev.content_id;
  elsif ev.content_kind = 'claim_message' then
    update public.claim_messages set hidden_at = null, hidden_by = null, hidden_reason = null where id = ev.content_id;
  else
    update public.post_claims
    set details = coalesce(ev.snapshot->>'details', details),
        details_hidden_at = null, details_hidden_by = null, details_hidden_reason = null
    where id = ev.content_id;
  end if;
  update private.moderation_evidence set restored_at = now(), restored_by = (select auth.uid()) where id = ev.id;
  insert into private.admin_audit_log (actor_id, action, entity_type, entity_id, case_id, detail)
  values ((select auth.uid()), 'content_restored', 'moderation_case', c.id, c.id, jsonb_build_object('reason', reason_text, 'evidence_id', ev.id));
end; $$;
revoke all on function public.admin_restore_content(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_restore_content(uuid, text) to authenticated;

commit;
