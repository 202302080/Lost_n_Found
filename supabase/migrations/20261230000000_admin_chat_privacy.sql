-- Keep private request text private from administrators. Admins still see the
-- reported message snapshot on a chat report, plus report metadata and the
-- hide/restore controls, but cannot read the opening response or other chat.
begin;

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
        'content_kind', cr.content_kind,
        'content_snapshot', case when cr.content_kind = 'message' then cr.content_snapshot else null end,
        'created_at', cr.created_at,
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
revoke all on function public.admin_get_case(uuid) from public, anon, authenticated;
grant execute on function public.admin_get_case(uuid) to authenticated;

create or replace function public.admin_get_claim(p_claim_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare payload jsonb;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  if p_claim_id is null then raise exception 'Request not found.'; end if;
  select jsonb_build_object(
    'claim', jsonb_build_object(
      'id', c.id, 'status', c.status,
      -- Private request text is never exposed to admins. Only the placeholder
      -- on an already-hidden response is returned.
      'details', case when c.details_hidden_at is not null then c.details else null end,
      'details_hidden_at', c.details_hidden_at, 'details_hidden_reason', c.details_hidden_reason,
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

commit;
