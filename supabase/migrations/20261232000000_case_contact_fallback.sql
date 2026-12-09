-- Contact details on a moderation case should never be empty when the
-- participants already supplied a contact number and Messenger for the post or
-- request. Prefer the saved profile contact, then fall back to the interaction
-- contact for that participant.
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
  select
    coalesce(rpc.contact, case
      when mc.reporter_id = coalesce(p.user_id, cp.user_id) then coalesce(p.contact, cp.contact)
      when mc.reporter_id = cl.requester_id then rcc.contact
    end),
    coalesce(rpc.messenger, case
      when mc.reporter_id = coalesce(p.user_id, cp.user_id) then coalesce(p.messenger, cp.messenger)
      when mc.reporter_id = cl.requester_id then rcc.messenger
    end),
    coalesce(upc.contact, case
      when mc.reported_user_id = coalesce(p.user_id, cp.user_id) then coalesce(p.contact, cp.contact)
      when mc.reported_user_id = cl.requester_id then rcc.contact
    end),
    coalesce(upc.messenger, case
      when mc.reported_user_id = coalesce(p.user_id, cp.user_id) then coalesce(p.messenger, cp.messenger)
      when mc.reported_user_id = cl.requester_id then rcc.messenger
    end)
  from private.moderation_cases mc
  left join public.posts p on p.id = mc.post_id
  left join public.post_claims cl on cl.id = mc.claim_id
  left join public.posts cp on cp.id = cl.post_id
  left join private.profile_contact rpc on rpc.user_id = mc.reporter_id
  left join private.profile_contact upc on upc.user_id = mc.reported_user_id
  left join private.requester_claim_contact rcc on rcc.claim_id = mc.claim_id
  where mc.id = c.id;
end; $$;
revoke all on function public.admin_get_case_contact(uuid) from public, anon, authenticated;
grant execute on function public.admin_get_case_contact(uuid) to authenticated;

commit;
