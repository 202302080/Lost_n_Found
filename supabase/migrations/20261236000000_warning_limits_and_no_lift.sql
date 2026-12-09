begin;

create or replace function public.admin_lift_restriction(p_restriction_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare r private.account_restrictions%rowtype; reason_text text;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  select * into r from private.account_restrictions where id = p_restriction_id for update;
  if not found then raise exception 'Restriction not found.'; end if;
  if r.kind = 'warning' then raise exception 'Warnings cannot be lifted.'; end if;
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

create or replace function public.admin_restrict_account(p_user_id uuid, p_kind text, p_reason text, p_ends_at timestamptz default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  restriction_id uuid;
  ban_id uuid;
  reason_text text;
  warning_count integer;
  ban_ends_at timestamptz;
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

    -- Progressive auto-suspension based on warnings within the last 90 days:
    -- 1st: nothing, 2nd: 30m, 3rd: 1d, 4th-9th: 3d, 10th+: permanent (until lifted by admin).
    select count(*) into warning_count
    from private.account_restrictions
    where user_id = p_user_id
      and kind = 'warning'
      and revoked_at is null
      and created_at >= now() - interval '90 days';

    if warning_count >= 2 then
      if warning_count = 2 then
        ban_ends_at := now() + interval '30 minutes';
        reason_text := 'Automatic 30-minute suspension after reaching 2 warnings.';
      elsif warning_count = 3 then
        ban_ends_at := now() + interval '1 day';
        reason_text := 'Automatic 1-day suspension after reaching 3 warnings.';
      elsif warning_count between 4 and 9 then
        ban_ends_at := now() + interval '3 days';
        reason_text := 'Automatic 3-day suspension after reaching ' || warning_count || ' warnings.';
      else
        ban_ends_at := null;
        reason_text := 'Automatic permanent suspension after reaching ' || warning_count || ' warnings. Contact an admin to lift.';
      end if;

      insert into private.account_restrictions (user_id, kind, reason, ends_at, created_by)
      values (
        p_user_id,
        'suspended',
        reason_text,
        ban_ends_at,
        (select auth.uid())
      ) returning id into ban_id;

      insert into private.admin_audit_log (actor_id, action, entity_type, entity_id, detail)
      values (
        (select auth.uid()),
        'account_restricted',
        'profile',
        p_user_id,
        jsonb_build_object(
          'restriction_id', ban_id,
          'kind', 'suspended',
          'reason', reason_text,
          'ends_at', ban_ends_at,
          'auto_escalated', true,
          'warning_count', warning_count
        )
      );

      insert into public.notifications (recipient_id, kind) values (p_user_id, 'account_restricted');
    end if;
  elsif p_kind in ('limited', 'suspended') then
    insert into public.notifications (recipient_id, kind) values (p_user_id, 'account_restricted');
  end if;

  return restriction_id;
end; $$;
revoke all on function public.admin_restrict_account(uuid, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.admin_restrict_account(uuid, text, text, timestamptz) to authenticated;

commit;
