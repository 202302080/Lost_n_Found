begin;

-- Dashboard indexes. The existing feed indexes already cover post recency and
-- post type recency, so only global activity ranges need new indexes.
create index if not exists profiles_created_at_idx
  on public.profiles (created_at desc, id desc);
create index if not exists claims_created_at_idx
  on public.post_claims (created_at desc, id desc);
create index if not exists claims_status_created_at_idx
  on public.post_claims (status, created_at desc, id desc);
create index if not exists claims_status_updated_at_idx
  on public.post_claims (status, updated_at desc);
create index if not exists post_reports_created_at_idx
  on public.post_reports (created_at desc, id desc);
create index if not exists moderation_cases_created_at_idx
  on private.moderation_cases (created_at desc, id desc);
create index if not exists admin_audit_log_created_at_idx
  on private.admin_audit_log (created_at desc, id desc);

-- One administrator-only read for the overview screen. Metrics are computed
-- from the live tables instead of cached counters, so the dashboard cannot
-- disagree with the moderation queue or the feeds.
create function public.admin_dashboard_overview(p_days integer default 30)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_days integer;
  v_since timestamptz;
  v_total_users integer;
  v_new_users integer;
  v_total_posts integer;
  v_lost_posts integer;
  v_found_posts integer;
  v_returned_posts integer;
  v_active_posts integer;
  v_hidden_posts integer;
  v_lost_returned integer;
  v_found_returned integer;
  v_total_claims integer;
  v_pending_claims integer;
  v_accepted_claims integer;
  v_completed_claims integer;
  v_rejected_claims integer;
  v_cancelled_claims integer;
  v_total_cases integer;
  v_submitted_cases integer;
  v_in_review_cases integer;
  v_resolved_cases integer;
  v_trend jsonb;
  v_recent_reports jsonb;
  v_recent_activity jsonb;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  if p_days is null or p_days < 1 or p_days > 365 then raise exception 'Invalid date range.'; end if;
  v_days := p_days;
  v_since := (current_date - (v_days - 1))::timestamptz;

  select count(*) into v_total_users from public.profiles;
  select count(*) into v_new_users from public.profiles where created_at >= v_since;

  select
    count(*),
    count(*) filter (where type = 'lost'),
    count(*) filter (where type = 'found'),
    count(*) filter (where status = 'returned'),
    count(*) filter (where status = 'active'),
    count(*) filter (where hidden_at is not null),
    count(*) filter (where type = 'lost' and status = 'returned'),
    count(*) filter (where type = 'found' and status = 'returned')
  into v_total_posts, v_lost_posts, v_found_posts, v_returned_posts,
    v_active_posts, v_hidden_posts, v_lost_returned, v_found_returned
  from public.posts;

  select
    count(*),
    count(*) filter (where status = 'pending'),
    count(*) filter (where status = 'accepted'),
    count(*) filter (where status = 'completed'),
    count(*) filter (where status = 'rejected'),
    count(*) filter (where status = 'cancelled')
  into v_total_claims, v_pending_claims, v_accepted_claims,
    v_completed_claims, v_rejected_claims, v_cancelled_claims
  from public.post_claims;

  select
    count(*),
    count(*) filter (where status = 'submitted'),
    count(*) filter (where status = 'in_review'),
    count(*) filter (where status = 'resolved')
  into v_total_cases, v_submitted_cases, v_in_review_cases, v_resolved_cases
  from private.moderation_cases;

  with days as (
    select generate_series(v_since, current_date::timestamptz, interval '1 day') as day
  ),
  post_daily as (
    select date_trunc('day', created_at) as day,
      count(*) as posts,
      count(*) filter (where type = 'lost') as lost,
      count(*) filter (where type = 'found') as found
    from public.posts
    where created_at >= v_since
    group by 1
  ),
  claim_daily as (
    select date_trunc('day', created_at) as day, count(*) as claims
    from public.post_claims
    where created_at >= v_since
    group by 1
  ),
  report_daily as (
    select date_trunc('day', created_at) as day, count(*) as reports
    from private.moderation_cases
    where created_at >= v_since
    group by 1
  ),
  return_daily as (
    select date_trunc('day', updated_at) as day, count(*) as returns
    from public.post_claims
    where status = 'completed' and updated_at >= v_since
    group by 1
  ),
  user_daily as (
    select date_trunc('day', created_at) as day, count(*) as users
    from public.profiles
    where created_at >= v_since
    group by 1
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'date', to_char(d.day, 'YYYY-MM-DD'),
    'posts', coalesce(pd.posts, 0),
    'lost', coalesce(pd.lost, 0),
    'found', coalesce(pd.found, 0),
    'claims', coalesce(cd.claims, 0),
    'reports', coalesce(rd.reports, 0),
    'returns', coalesce(ret.returns, 0),
    'users', coalesce(ud.users, 0)
  ) order by d.day), '[]'::jsonb)
  into v_trend
  from days d
  left join post_daily pd on pd.day = d.day
  left join claim_daily cd on cd.day = d.day
  left join report_daily rd on rd.day = d.day
  left join return_daily ret on ret.day = d.day
  left join user_daily ud on ud.day = d.day;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', q.id,
    'source_kind', q.source_kind,
    'status', q.status,
    'priority', q.priority,
    'subject', q.subject,
    'reason', q.reason,
    'reporter_name', q.reporter_name,
    'created_at', q.created_at
  ) order by q.created_at desc, q.id desc), '[]'::jsonb)
  into v_recent_reports
  from (
    select * from private.v_moderation_queue
    order by created_at desc, id desc
    limit 5
  ) q;

  select coalesce(jsonb_agg(jsonb_build_object(
    'kind', a.kind,
    'action', a.action,
    'title', a.title,
    'detail', a.detail,
    'actor_name', a.actor_name,
    'created_at', a.created_at
  ) order by a.created_at desc, a.tiebreaker desc), '[]'::jsonb)
  into v_recent_activity
  from (
    select * from (
      select 'admin'::text as kind, l.action, l.entity_type as title,
        l.detail->>'reason' as detail,
        coalesce(nullif(btrim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')), ''), 'Administrator') as actor_name,
        l.created_at, l.id::text as tiebreaker
      from private.admin_audit_log l
      left join public.profiles p on p.id = l.actor_id
      union all
      select 'user', 'user_joined',
        coalesce(nullif(btrim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')), ''), 'CVSU user'),
        'Joined the app', null, p.created_at, p.id::text
      from public.profiles p
      union all
      select 'post', 'post_created', p.item,
        case p.type when 'lost' then 'Lost item report' else 'Found item report' end,
        coalesce(nullif(btrim(coalesce(pr.first_name, '') || ' ' || coalesce(pr.last_name, '')), ''), 'CVSU user'),
        p.created_at, p.id::text
      from public.posts p
      left join public.profiles pr on pr.id = p.user_id
      union all
      select 'claim', 'claim_created', cp.item,
        'New request', coalesce(nullif(btrim(coalesce(pr.first_name, '') || ' ' || coalesce(pr.last_name, '')), ''), 'CVSU user'),
        c.created_at, c.id::text
      from public.post_claims c
      join public.posts cp on cp.id = c.post_id
      left join public.profiles pr on pr.id = c.requester_id
    ) activity
    order by activity.created_at desc, activity.tiebreaker desc
    limit 8
  ) a;

  return jsonb_build_object(
    'generated_at', now(),
    'range_days', v_days,
    'range_start', v_since,
    'totals', jsonb_build_object(
      'users', v_total_users,
      'new_users', v_new_users,
      'posts', v_total_posts,
      'lost_posts', v_lost_posts,
      'found_posts', v_found_posts,
      'active_posts', v_active_posts,
      'returned_posts', v_returned_posts,
      'hidden_posts', v_hidden_posts,
      'claims', v_total_claims,
      'pending_claims', v_pending_claims,
      'accepted_claims', v_accepted_claims,
      'completed_claims', v_completed_claims,
      'rejected_claims', v_rejected_claims,
      'cancelled_claims', v_cancelled_claims,
      'approved_claims', v_accepted_claims + v_completed_claims,
      'reports', v_total_cases,
      'pending_reports', v_submitted_cases,
      'in_review_reports', v_in_review_cases,
      'resolved_reports', v_resolved_cases
    ),
    'recovery', jsonb_build_object(
      'overall', case when v_total_posts = 0 then 0 else round(v_returned_posts::numeric / v_total_posts, 4) end,
      'lost', case when v_lost_posts = 0 then 0 else round(v_lost_returned::numeric / v_lost_posts, 4) end,
      'found', case when v_found_posts = 0 then 0 else round(v_found_returned::numeric / v_found_posts, 4) end
    ),
    'by_type', jsonb_build_object(
      'lost', jsonb_build_object('total', v_lost_posts, 'active', v_lost_posts - v_lost_returned, 'returned', v_lost_returned),
      'found', jsonb_build_object('total', v_found_posts, 'active', v_found_posts - v_found_returned, 'returned', v_found_returned)
    ),
    'by_status', jsonb_build_object(
      'active', v_active_posts,
      'returned', v_returned_posts,
      'hidden', v_hidden_posts
    ),
    'claims_by_status', jsonb_build_object(
      'pending', v_pending_claims,
      'accepted', v_accepted_claims,
      'completed', v_completed_claims,
      'rejected', v_rejected_claims,
      'cancelled', v_cancelled_claims
    ),
    'reports_by_status', jsonb_build_object(
      'submitted', v_submitted_cases,
      'in_review', v_in_review_cases,
      'resolved', v_resolved_cases
    ),
    'trend', v_trend,
    'recent_reports', v_recent_reports,
    'recent_activity', v_recent_activity
  );
end; $$;
revoke all on function public.admin_dashboard_overview(integer) from public, anon, authenticated;
grant execute on function public.admin_dashboard_overview(integer) to authenticated;

commit;
