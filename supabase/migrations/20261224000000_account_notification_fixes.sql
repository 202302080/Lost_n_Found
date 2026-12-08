begin;

-- Members need to know when an administrator changes their account access, and
-- a suspended member must still be able to read that notice. Restriction reasons
-- stay in the internal audit log; notifications remain generic.

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'request_created', 'request_accepted', 'request_declined', 'request_cancelled',
  'handover_confirmed', 'handover_completed', 'message_received',
  'reopen_requested', 'reopen_accepted', 'reopen_declined',
  'report_reply', 'report_status_changed', 'moderation_case_created',
  'content_hidden', 'content_restored',
  'account_restricted', 'account_restriction_lifted'
));

-- Warnings stay internal. Limited and suspended restrictions change what the
-- member can do, so they are notified and can review the status on their profile.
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
  if p_kind in ('limited', 'suspended') then
    insert into public.notifications (recipient_id, kind) values (p_user_id, 'account_restricted');
  end if;
  return restriction_id;
end; $$;
revoke all on function public.admin_restrict_account(uuid, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.admin_restrict_account(uuid, text, text, timestamptz) to authenticated;

create or replace function public.admin_lift_restriction(p_restriction_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare r private.account_restrictions%rowtype; reason_text text;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  select * into r from private.account_restrictions where id = p_restriction_id for update;
  if not found then raise exception 'Restriction not found.'; end if;
  if r.revoked_at is not null then raise exception 'This restriction was already lifted.'; end if;
  reason_text := nullif(btrim(coalesce(p_reason, '')), '');
  if reason_text is null or char_length(reason_text) < 5 or char_length(reason_text) > 1000 then raise exception 'Enter a reason between 5 and 1000 characters.'; end if;
  update private.account_restrictions set revoked_at = now(), revoked_by = (select auth.uid()) where id = r.id;
  insert into private.admin_audit_log (actor_id, action, entity_type, entity_id, detail)
  values ((select auth.uid()), 'account_restriction_lifted', 'profile', r.user_id, jsonb_build_object('restriction_id', r.id, 'reason', reason_text));
  if r.kind in ('limited', 'suspended') then
    insert into public.notifications (recipient_id, kind) values (r.user_id, 'account_restriction_lifted');
  end if;
end; $$;
revoke all on function public.admin_lift_restriction(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_lift_restriction(uuid, text) to authenticated;

-- A suspended member still needs to see the notice explaining the suspension.
-- Keep the verified-account and own-recipient checks; only remove the suspension
-- gate from the member's own inbox.
drop policy notifications_read_own on public.notifications;
create policy notifications_read_own on public.notifications for select to authenticated
  using (coalesce(private.is_verified_cvsu_user(), false) and recipient_id = (select auth.uid()));
drop policy notifications_update_own on public.notifications;
create policy notifications_update_own on public.notifications for update to authenticated
  using (coalesce(private.is_verified_cvsu_user(), false) and recipient_id = (select auth.uid()))
  with check (coalesce(private.is_verified_cvsu_user(), false) and recipient_id = (select auth.uid()));

-- A suspended member still needs their own profile to load the app shell and
-- read those notices. Other profiles remain hidden.
drop policy profiles_read on public.profiles;
create policy profiles_read on public.profiles for select to authenticated
  using (
    (coalesce(private.is_verified_cvsu_user(), false) and not coalesce(private.is_account_suspended(), false))
    or id = (select auth.uid())
  );

-- Member-facing account status. The internal reason and administrator identity
-- stay private; this only reports the current level and when it ends.
create function public.get_my_account_status()
returns table (restriction_level text, ends_at timestamptz)
language sql stable security definer set search_path = '' as $$
  with current_level as (
    select private.account_restriction_level((select auth.uid())) as level
  )
  select current_level.level,
    (
      select r.ends_at
      from private.account_restrictions r
      where r.user_id = (select auth.uid())
        and r.kind = current_level.level
        and r.revoked_at is null
        and r.starts_at <= now()
        and (r.ends_at is null or r.ends_at > now())
      order by r.ends_at nulls first, r.created_at desc, r.id desc
      limit 1
    ) as ends_at
  from current_level;
$$;
revoke all on function public.get_my_account_status() from public, anon, authenticated;
grant execute on function public.get_my_account_status() to authenticated;

commit;
