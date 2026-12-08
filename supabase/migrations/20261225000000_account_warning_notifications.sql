begin;

-- Warnings now notify the account, while limited and suspended restrictions keep
-- the existing account_restricted notice. Reasons and administrator identity stay
-- in the internal audit log; every notification remains generic.

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'request_created', 'request_accepted', 'request_declined', 'request_cancelled',
  'handover_confirmed', 'handover_completed', 'message_received',
  'reopen_requested', 'reopen_accepted', 'reopen_declined',
  'report_reply', 'report_status_changed', 'moderation_case_created',
  'content_hidden', 'content_restored',
  'account_restricted', 'account_restriction_lifted', 'account_warned'
));

create or replace function public.admin_restrict_account(p_user_id uuid, p_kind text, p_reason text, p_ends_at timestamptz default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare restriction_id uuid; reason_text text;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  if p_user_id is null or p_user_id = (select auth.uid()) then raise exception 'Choose another account.'; end if;
  if p_kind is null or p_kind not in ('warning', 'limited', 'suspended') then raise exception 'Choose a restriction type.'; end if;
  reason_text := nullif(btrim(coalesce(p_reason, '')), '');
  if reason_text is null or char_length(reason_text) < 5 or char_length(reason_text) > 1000 then raise exception 'Enter a reason between 5 and 1000 characters.'; end if;
  if p_ends_at is not null and p_ends_at <= now() then raise exception 'Choose a future end date.'; end if;
  insert into private.account_restrictions (user_id, kind, reason, ends_at, created_by)
  values (p_user_id, p_kind, reason_text, p_ends_at, (select auth.uid())) returning id into restriction_id;
  insert into private.admin_audit_log (actor_id, action, entity_type, entity_id, detail)
  values ((select auth.uid()), 'account_restricted', 'profile', p_user_id, jsonb_build_object('restriction_id', restriction_id, 'kind', p_kind, 'reason', reason_text, 'ends_at', p_ends_at));
  if p_kind = 'warning' then
    insert into public.notifications (recipient_id, kind) values (p_user_id, 'account_warned');
  elsif p_kind in ('limited', 'suspended') then
    insert into public.notifications (recipient_id, kind) values (p_user_id, 'account_restricted');
  end if;
  return restriction_id;
end; $$;
revoke all on function public.admin_restrict_account(uuid, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.admin_restrict_account(uuid, text, text, timestamptz) to authenticated;

commit;
