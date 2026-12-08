-- Categorize post reports while retaining older reports and clients.
alter table public.post_reports add column category text not null default 'unspecified'
  check (category in ('fraud', 'harassment', 'inappropriate', 'spam', 'other', 'unspecified'));
grant insert (category) on public.post_reports to authenticated;

create or replace view private.v_moderation_queue as
select
  c.id, c.source_kind, c.status, c.priority, c.outcome, c.version,
  c.created_at, c.updated_at, c.resolved_at,
  c.post_id, c.claim_id, c.reporter_id, c.reported_user_id,
  coalesce(nullif(btrim(coalesce(rp.first_name, '') || ' ' || coalesce(rp.last_name, '')), ''), 'CVSU user') as reporter_name,
  case when up.id is null then null else coalesce(nullif(btrim(coalesce(up.first_name, '') || ' ' || coalesce(up.last_name, '')), ''), 'CVSU user') end as reported_name,
  coalesce(p.item, cp.item) as subject,
  coalesce(pr.reason, cr.reason, ha.explanation) as reason,
  coalesce(pr.category, cr.category) as category,
  cr.content_kind as content_kind,
  coalesce(pr.created_at, cr.created_at, ha.created_at) as source_created_at,
  p.hidden_at as post_hidden_at
from private.moderation_cases c
left join public.post_reports pr on pr.id = c.post_report_id
left join public.chat_reports cr on cr.id = c.chat_report_id
left join private.handover_appeals ha on ha.id = c.handover_appeal_id
left join public.posts p on p.id = c.post_id
left join public.post_claims cl on cl.id = c.claim_id
left join public.posts cp on cp.id = cl.post_id
left join public.profiles rp on rp.id = c.reporter_id
left join public.profiles up on up.id = c.reported_user_id;

create or replace function public.admin_get_case(p_case_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare payload jsonb;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  if p_case_id is null then raise exception 'Case not found.'; end if;
  select jsonb_build_object(
    'case', to_jsonb(c),
    'source', case c.source_kind
      when 'post_report' then jsonb_build_object(
        'kind', 'post_report', 'reason', pr.reason, 'category', pr.category, 'created_at', pr.created_at,
        'post', case when p.id is null then null else jsonb_build_object(
          'id', p.id, 'user_id', p.user_id, 'type', p.type, 'item', p.item,
          'description', p.description, 'status', p.status, 'created_at', p.created_at, 'hidden_at', p.hidden_at
        ) end
      )
      when 'chat_report' then jsonb_build_object(
        'kind', 'chat_report', 'reason', cr.reason, 'category', cr.category,
        'content_kind', cr.content_kind, 'content_snapshot', cr.content_snapshot, 'created_at', cr.created_at,
        'content_hidden_at', case when cr.content_kind = 'message'
          then (select m.hidden_at from public.claim_messages m where m.id = cr.message_id)
          else cl.details_hidden_at end
      )
      else jsonb_build_object(
        'kind', 'handover_appeal', 'explanation', ha.explanation, 'created_at', ha.created_at
      )
    end,
    'reporter', case when rp.id is null then null else jsonb_build_object('id', rp.id, 'first_name', rp.first_name, 'last_name', rp.last_name) end,
    'reported_user', case when up.id is null then null else jsonb_build_object('id', up.id, 'first_name', up.first_name, 'last_name', up.last_name) end,
    'claim', case when cl.id is null then null else jsonb_build_object(
      'id', cl.id, 'status', cl.status, 'post_item', cp.item, 'post_type', cp.type,
      'poster_id', cl.poster_id, 'requester_id', cl.requester_id, 'created_at', cl.created_at
    ) end,
    'related', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', q.id, 'source_kind', q.source_kind, 'status', q.status,
        'reason', q.reason, 'created_at', q.created_at
      ) order by q.created_at desc, q.id desc)
      from private.v_moderation_queue q
      where q.id <> c.id
        and ((c.claim_id is not null and q.claim_id = c.claim_id) or (c.post_id is not null and q.post_id = c.post_id))
    ), '[]'::jsonb),
    'comments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'author_id', m.author_id,
        'author_name', coalesce(nullif(btrim(coalesce(ap.first_name, '') || ' ' || coalesce(ap.last_name, '')), ''), 'Administrator'),
        'body', m.body, 'visibility', m.visibility, 'created_at', m.created_at
      ) order by m.created_at, m.id)
      from private.moderation_comments m
      left join public.profiles ap on ap.id = m.author_id
      where m.case_id = c.id
    ), '[]'::jsonb),
    'audit', coalesce((
      select jsonb_agg(jsonb_build_object(
        'action', a.action,
        'actor_name', case when aa.id is null then 'System' else coalesce(nullif(btrim(coalesce(aa.first_name, '') || ' ' || coalesce(aa.last_name, '')), ''), 'Administrator') end,
        'detail', a.detail, 'created_at', a.created_at
      ) order by a.created_at, a.id)
      from private.admin_audit_log a
      left join public.profiles aa on aa.id = a.actor_id
      where a.case_id = c.id
    ), '[]'::jsonb),
    'restrictions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'kind', r.kind, 'reason', r.reason, 'starts_at', r.starts_at,
        'ends_at', r.ends_at, 'revoked_at', r.revoked_at, 'created_at', r.created_at
      ) order by r.created_at desc)
      from private.account_restrictions r
      where r.user_id = c.reported_user_id
    ), '[]'::jsonb)
  ) into payload
  from private.moderation_cases c
  left join public.post_reports pr on pr.id = c.post_report_id
  left join public.chat_reports cr on cr.id = c.chat_report_id
  left join private.handover_appeals ha on ha.id = c.handover_appeal_id
  left join public.posts p on p.id = c.post_id
  left join public.post_claims cl on cl.id = c.claim_id
  left join public.posts cp on cp.id = cl.post_id
  left join public.profiles rp on rp.id = c.reporter_id
  left join public.profiles up on up.id = c.reported_user_id
  where c.id = p_case_id;
  if payload is null then raise exception 'Case not found.'; end if;
  return payload;
end; $$;
create or replace function public.list_my_reports(p_offset integer default 0)
returns table(id uuid, source_kind text, category text, reason text, status text, created_at timestamptz, reply text, replied_at timestamptz, claim_id uuid, post_id uuid, subject text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if private.is_account_suspended() then raise exception 'Your account is suspended.'; end if;
  if p_offset is null or p_offset < 0 or p_offset > 100000 then raise exception 'Invalid report offset.'; end if;
  return query
  select c.id, c.source_kind, nullif(coalesce(pr.category, cr.category), ''), coalesce(pr.reason, cr.reason, ha.explanation),
    c.status, c.created_at, response.body, response.created_at, c.claim_id, c.post_id,
    coalesce(p.item, cp.item)
  from private.moderation_cases c
  left join public.post_reports pr on pr.id = c.post_report_id
  left join public.chat_reports cr on cr.id = c.chat_report_id
  left join private.handover_appeals ha on ha.id = c.handover_appeal_id
  left join public.posts p on p.id = c.post_id
  left join public.post_claims cl on cl.id = c.claim_id
  left join public.posts cp on cp.id = cl.post_id
  left join lateral (
    select m.body, m.created_at from private.moderation_comments m
    where m.case_id = c.id and m.visibility = 'reporter'
    order by m.created_at desc, m.id desc limit 1
  ) response on true
  where c.reporter_id = (select auth.uid())
  order by c.created_at desc, c.id desc
  limit 30 offset p_offset;
end; $$;
create function public.admin_list_cases_by_category(
  p_status text default null,
  p_source text default null,
  p_priority text default null,
  p_offset integer default 0,
  p_limit integer default 30,
  p_category text default null
)
returns table(
  id uuid, source_kind text, status text, priority text, outcome text,
  reporter_id uuid, reporter_name text, reported_user_id uuid, reported_name text,
  subject text, reason text, category text, content_kind text,
  created_at timestamptz, updated_at timestamptz, version integer
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  if p_offset is null or p_offset < 0 or p_offset > 100000 then raise exception 'Invalid offset.'; end if;
  if p_limit is null or p_limit < 1 or p_limit > 100 then raise exception 'Invalid limit.'; end if;
  if p_status is not null and p_status not in ('submitted', 'in_review', 'resolved') then raise exception 'Invalid status.'; end if;
  if p_source is not null and p_source not in ('post_report', 'chat_report', 'handover_appeal') then raise exception 'Invalid source.'; end if;
  if p_priority is not null and p_priority not in ('low', 'normal', 'high', 'urgent') then raise exception 'Invalid priority.'; end if;
  if p_category is not null and p_category not in ('fraud', 'harassment', 'inappropriate', 'spam', 'other', 'unspecified') then raise exception 'Invalid category.'; end if;
  return query select q.id, q.source_kind, q.status, q.priority, q.outcome,
    q.reporter_id, q.reporter_name, q.reported_user_id, q.reported_name,
    q.subject, q.reason, q.category, q.content_kind, q.created_at, q.updated_at, q.version
  from private.v_moderation_queue q
  where (p_status is null or q.status = p_status)
    and (p_source is null or q.source_kind = p_source)
    and (p_priority is null or q.priority = p_priority)
    and (p_category is null or q.category = p_category)
  order by case q.priority when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end,
    q.created_at desc, q.id desc
  limit p_limit offset p_offset;
end; $$;
revoke all on function public.admin_list_cases_by_category(text, text, text, integer, integer, text) from public, anon, authenticated;
grant execute on function public.admin_list_cases_by_category(text, text, text, integer, integer, text) to authenticated;
