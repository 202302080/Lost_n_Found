-- Automatically post a reporter-visible response in private.moderation_comments
-- (and notify the reporter) when an administrator updates case status/outcome,
-- hides reported content, or restores reported content. Internal rationales
-- remain administrator-only.
begin;

create or replace function private.case_auto_reply_text(p_status text, p_outcome text)
returns text language sql immutable set search_path = '' as $$
  select case
    when p_status = 'submitted' then 'Your report has been reopened and returned to the submission queue.'
    when p_status = 'in_review' then 'An administrator is currently reviewing your report.'
    when p_status = 'resolved' then case p_outcome
      when 'no_action' then 'Your report was reviewed and resolved. No further action was needed.'
      when 'information_provided' then 'Your report was reviewed and resolved with the requested information.'
      when 'content_hidden' then 'Your report was reviewed and resolved. The reported content has been hidden.'
      when 'account_restricted' then 'Your report was reviewed and resolved. Appropriate account restrictions have been applied.'
      when 'account_suspended' then 'Your report was reviewed and resolved. The reported account has been suspended.'
      when 'escalated' then 'Your report was reviewed and has been escalated for further handling.'
      when 'duplicate' then 'Your report was resolved as a duplicate of an existing case.'
      else 'Your report has been reviewed and resolved by an administrator.'
    end
    else 'Your report has been updated by an administrator.'
  end;
$$;

create or replace function public.admin_update_case(
  p_case_id uuid,
  p_expected_version integer,
  p_status text default null,
  p_outcome text default null,
  p_priority text default null,
  p_reason text default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c private.moderation_cases%rowtype;
  new_status text;
  new_priority text;
  new_outcome text;
  reason_text text;
  auto_reply text;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  select * into c from private.moderation_cases where id = p_case_id for update;
  if not found then raise exception 'Case not found.'; end if;
  if p_expected_version is null or p_expected_version <> c.version then raise exception 'CASE_CONFLICT'; end if;
  new_status := coalesce(p_status, c.status);
  new_priority := coalesce(p_priority, c.priority);
  if new_status not in ('submitted', 'in_review', 'resolved') then raise exception 'Invalid status.'; end if;
  if new_priority not in ('low', 'normal', 'high', 'urgent') then raise exception 'Invalid priority.'; end if;
  if p_outcome is not null and p_outcome not in ('no_action', 'information_provided', 'content_hidden', 'account_restricted', 'account_suspended', 'escalated', 'duplicate', 'other') then raise exception 'Invalid outcome.'; end if;
  new_outcome := case when new_status = 'resolved' then coalesce(p_outcome, c.outcome) else null end;
  if new_status = 'resolved' and new_outcome is null then raise exception 'Choose an outcome before resolving.'; end if;
  reason_text := nullif(btrim(coalesce(p_reason, '')), '');
  if p_reason is not null and reason_text is not null and char_length(reason_text) > 1000 then raise exception 'Keep the note under 1000 characters.'; end if;
  update private.moderation_cases
  set status = new_status,
      priority = new_priority,
      outcome = new_outcome,
      resolved_at = case when new_status = 'resolved' then coalesce(c.resolved_at, now()) else null end,
      resolved_by = case when new_status = 'resolved' then coalesce(c.resolved_by, (select auth.uid())) else null end,
      version = c.version + 1
  where id = c.id;
  insert into private.admin_audit_log (actor_id, action, entity_type, entity_id, case_id, detail)
  values ((select auth.uid()), 'case_updated', 'moderation_case', c.id, c.id, jsonb_build_object(
    'from_status', c.status, 'to_status', new_status,
    'from_priority', c.priority, 'to_priority', new_priority,
    'from_outcome', c.outcome, 'to_outcome', new_outcome,
    'reason', reason_text
  ));
  if c.reporter_id is not null and (
    new_status is distinct from c.status
    or (new_status = 'resolved' and new_outcome is distinct from c.outcome)
  ) then
    auto_reply := private.case_auto_reply_text(new_status, new_outcome);
    insert into private.moderation_comments (case_id, author_id, body, visibility)
    values (c.id, (select auth.uid()), auto_reply, 'reporter');
    insert into public.notifications (recipient_id, claim_id, case_id, kind)
    values (
      c.reporter_id,
      c.claim_id,
      c.id,
      case when new_status is distinct from c.status then 'report_status_changed' else 'report_reply' end
    );
  end if;
  return public.admin_get_case(c.id);
end; $$;
revoke all on function public.admin_update_case(uuid, integer, text, text, text, text) from public, anon, authenticated;
grant execute on function public.admin_update_case(uuid, integer, text, text, text, text) to authenticated;

create or replace function public.admin_hide_content(p_case_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare c private.moderation_cases%rowtype; cr public.chat_reports%rowtype; m public.claim_messages%rowtype; cl public.post_claims%rowtype; reason_text text; evidence_id uuid;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  select * into c from private.moderation_cases where id = p_case_id for update;
  if not found then raise exception 'Case not found.'; end if;
  reason_text := nullif(btrim(coalesce(p_reason, '')), '');
  if reason_text is null or char_length(reason_text) < 5 or char_length(reason_text) > 1000 then raise exception 'Enter a reason between 5 and 1000 characters.'; end if;
  if c.source_kind = 'post_report' then
    if c.post_id is null then raise exception 'The reported post is no longer available.'; end if;
    if exists (select 1 from public.posts where id = c.post_id and hidden_at is not null) then raise exception 'This content is already hidden.'; end if;
    insert into private.moderation_evidence (case_id, content_kind, content_id, snapshot)
    select c.id, 'post', p.id, jsonb_build_object('item', p.item, 'description', p.description, 'type', p.type, 'status', p.status)
    from public.posts p where p.id = c.post_id returning id into evidence_id;
    update public.posts set hidden_at = now(), hidden_by = (select auth.uid()), hidden_reason = reason_text where id = c.post_id;
  elsif c.source_kind = 'chat_report' then
    select * into cr from public.chat_reports where id = c.chat_report_id;
    if not found then raise exception 'The reported content is no longer available.'; end if;
    if cr.content_kind = 'message' and cr.message_id is not null then
      select * into m from public.claim_messages where id = cr.message_id for update;
      if not found then raise exception 'The reported message is no longer available.'; end if;
      if m.hidden_at is not null then raise exception 'This content is already hidden.'; end if;
      insert into private.moderation_evidence (case_id, content_kind, content_id, snapshot)
      values (c.id, 'claim_message', m.id, jsonb_build_object('body', m.body, 'sender_id', m.sender_id, 'claim_id', m.claim_id, 'created_at', m.created_at))
      returning id into evidence_id;
      update public.claim_messages set hidden_at = now(), hidden_by = (select auth.uid()), hidden_reason = reason_text where id = m.id;
    else
      select * into cl from public.post_claims where id = cr.claim_id for update;
      if not found then raise exception 'The reported response is no longer available.'; end if;
      if cl.details_hidden_at is not null then raise exception 'This content is already hidden.'; end if;
      insert into private.moderation_evidence (case_id, content_kind, content_id, snapshot)
      values (c.id, 'claim_details', cl.id, jsonb_build_object('details', cl.details, 'requester_id', cl.requester_id, 'created_at', cl.created_at))
      returning id into evidence_id;
      update public.post_claims
      set details = '[Content hidden by an administrator]',
          details_hidden_at = now(), details_hidden_by = (select auth.uid()), details_hidden_reason = reason_text
      where id = cl.id;
    end if;
  else
    raise exception 'This case has no reportable content to hide.';
  end if;
  insert into private.admin_audit_log (actor_id, action, entity_type, entity_id, case_id, detail)
  values ((select auth.uid()), 'content_hidden', 'moderation_case', c.id, c.id, jsonb_build_object('reason', reason_text, 'evidence_id', evidence_id));
  if c.reporter_id is not null then
    insert into private.moderation_comments (case_id, author_id, body, visibility)
    values (c.id, (select auth.uid()), 'An administrator hid the reported content after reviewing your report.', 'reporter');
    insert into public.notifications (recipient_id, claim_id, case_id, kind)
    values (c.reporter_id, c.claim_id, c.id, 'report_reply');
  end if;
end; $$;
revoke all on function public.admin_hide_content(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_hide_content(uuid, text) to authenticated;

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
  if c.reporter_id is not null then
    insert into private.moderation_comments (case_id, author_id, body, visibility)
    values (c.id, (select auth.uid()), 'An administrator restored the reported content after reviewing your report.', 'reporter');
    insert into public.notifications (recipient_id, claim_id, case_id, kind)
    values (c.reporter_id, c.claim_id, c.id, 'report_reply');
  end if;
end; $$;
revoke all on function public.admin_restore_content(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_restore_content(uuid, text) to authenticated;

commit;
