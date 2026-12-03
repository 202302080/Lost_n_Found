begin;

-- Only the requester in an accepted handover may see the poster's contact.
create function public.get_accepted_request_contact(p_claim_id uuid)
returns table(contact text, messenger text)
language sql stable security definer set search_path = '' as $$
  select p.contact, p.messenger
  from public.post_claims c
  join public.posts p on p.id = c.post_id and p.user_id = c.poster_id
  where c.id = p_claim_id
    and c.requester_id = auth.uid()
    and c.status = 'accepted'
    and p.status = 'active'
    and coalesce(private.is_verified_cvsu_user(), false)
    and not private.communication_blocked(c.poster_id, c.requester_id);
$$;
revoke all on function public.get_accepted_request_contact(uuid) from public, anon, authenticated;
grant execute on function public.get_accepted_request_contact(uuid) to authenticated;
commit;
