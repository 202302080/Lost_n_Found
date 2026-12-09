-- Show the saved profile contact number and Messenger for both participants in
-- a moderation case instead of per-post contact details and account emails.
begin;

drop function if exists public.admin_get_case_contact(uuid);

create function public.admin_get_case_contact(p_case_id uuid)
returns table(
  reporter_contact text,
  reporter_messenger text,
  reported_contact text,
  reported_messenger text
)
language plpgsql security definer set search_path = '' as $$
declare c private.moderation_cases%rowtype;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  select * into c from private.moderation_cases where id = p_case_id;
  if not found then raise exception 'Case not found.'; end if;
  insert into private.admin_audit_log (actor_id, action, entity_type, entity_id, case_id, detail)
  values ((select auth.uid()), 'case_contact_viewed', 'moderation_case', c.id, c.id, jsonb_build_object('reason', 'Administrator viewed contact details'));
  return query
  select rpc.contact, rpc.messenger, upc.contact, upc.messenger
  from private.moderation_cases mc
  left join private.profile_contact rpc on rpc.user_id = mc.reporter_id
  left join private.profile_contact upc on upc.user_id = mc.reported_user_id
  where mc.id = c.id;
end; $$;
revoke all on function public.admin_get_case_contact(uuid) from public, anon, authenticated;
grant execute on function public.admin_get_case_contact(uuid) to authenticated;

commit;
