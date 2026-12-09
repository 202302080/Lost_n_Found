-- Reporters can continue the conversation with administrators from My reports.
-- Reporter messages are stored as reporter-visible case comments and notify the
-- active administrators. The latest administrator reply is still returned by
-- list_my_reports; reporter messages are read separately as a thread.
begin;

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'request_created', 'request_accepted', 'request_declined', 'request_cancelled',
  'handover_confirmed', 'handover_completed', 'message_received',
  'reopen_requested', 'reopen_accepted', 'reopen_declined',
  'report_reply', 'report_status_changed', 'moderation_case_created',
  'content_hidden', 'content_restored',
  'account_restricted', 'account_restriction_lifted', 'account_warned',
  'report_reporter_reply'
));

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
    where m.case_id = c.id and m.visibility = 'reporter' and m.author_id <> c.reporter_id
    order by m.created_at desc, m.id desc limit 1
  ) response on true
  where c.reporter_id = (select auth.uid())
  order by c.created_at desc, c.id desc
  limit 30 offset p_offset;
end; $$;
revoke all on function public.list_my_reports(integer) from public, anon, authenticated;
grant execute on function public.list_my_reports(integer) to authenticated;

create function public.get_my_report_thread(p_case_id uuid)
returns table(id uuid, body text, created_at timestamptz, from_admin boolean)
language plpgsql stable security definer set search_path = '' as $$
declare c private.moderation_cases%rowtype;
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if private.is_account_suspended() then raise exception 'Your account is suspended.'; end if;
  if p_case_id is null then raise exception 'Report not found.'; end if;
  select * into c from private.moderation_cases where id = p_case_id and reporter_id = (select auth.uid());
  if not found then raise exception 'Report not found.'; end if;
  return query
  select m.id, m.body, m.created_at, m.author_id <> c.reporter_id
  from private.moderation_comments m
  where m.case_id = c.id and m.visibility = 'reporter'
  order by m.created_at, m.id;
end; $$;
revoke all on function public.get_my_report_thread(uuid) from public, anon, authenticated;
grant execute on function public.get_my_report_thread(uuid) to authenticated;

create function public.reply_to_report(p_case_id uuid, p_body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c private.moderation_cases%rowtype; message_id uuid; body_text text; admin_id uuid;
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if private.is_account_suspended() then raise exception 'Your account is suspended.'; end if;
  if p_case_id is null then raise exception 'Report not found.'; end if;
  body_text := nullif(btrim(coalesce(p_body, '')), '');
  if body_text is null or char_length(body_text) > 4000 then raise exception 'Enter a message between 1 and 4000 characters.'; end if;
  select * into c from private.moderation_cases where id = p_case_id and reporter_id = (select auth.uid());
  if not found then raise exception 'Report not found.'; end if;
  insert into private.moderation_comments (case_id, author_id, body, visibility)
  values (c.id, (select auth.uid()), body_text, 'reporter')
  returning id into message_id;
  insert into private.admin_audit_log (actor_id, action, entity_type, entity_id, case_id, detail)
  values ((select auth.uid()), 'reporter_commented', 'moderation_case', c.id, c.id, jsonb_build_object('comment_id', message_id));
  for admin_id in
    select a.user_id from private.admin_users a
    where a.revoked_at is null and a.user_id <> (select auth.uid())
  loop
    insert into public.notifications (recipient_id, claim_id, case_id, kind)
    values (admin_id, c.claim_id, c.id, 'report_reporter_reply');
  end loop;
  return message_id;
end; $$;
revoke all on function public.reply_to_report(uuid, text) from public, anon, authenticated;
grant execute on function public.reply_to_report(uuid, text) to authenticated;

commit;
