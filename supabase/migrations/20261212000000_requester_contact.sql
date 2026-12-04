begin;

-- Requester contact information is not part of the readable claim row.
create table private.requester_claim_contact (
  claim_id uuid primary key references public.post_claims(id) on delete cascade,
  contact text not null check (contact ~ '^09[0-9]{9}$'),
  messenger text not null check (char_length(trim(messenger)) between 1 and 200)
);
revoke all on private.requester_claim_contact from public, anon, authenticated;

create function public.set_requester_claim_contact(p_claim_id uuid, p_contact text, p_messenger text)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.post_claims%rowtype;
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if p_contact is null or p_contact !~ '^09[0-9]{9}$' then raise exception 'Enter an 11-digit Philippine mobile number starting with 09.'; end if;
  if p_messenger is null or char_length(trim(p_messenger)) not between 1 and 200 then raise exception 'Enter your Messenger account.'; end if;
  select * into c from public.post_claims where id = p_claim_id for update;
  if not found or c.requester_id <> auth.uid() or c.status not in ('pending','accepted') then raise exception 'This request is unavailable.'; end if;
  if private.communication_blocked(c.poster_id, c.requester_id) then raise exception 'Communication is unavailable for this user.'; end if;
  insert into private.requester_claim_contact(claim_id, contact, messenger) values (c.id, p_contact, trim(p_messenger))
  on conflict (claim_id) do update set contact = excluded.contact, messenger = excluded.messenger;
  -- Notify claim subscribers without exposing the private contact values.
  update public.post_claims set updated_at = now() where id = c.id;
end; $$;

create function public.create_post_claim_with_contact(p_post_id uuid, p_details text, p_contact text, p_messenger text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare result_id uuid;
begin
  result_id := public.create_post_claim(p_post_id, p_details);
  perform public.set_requester_claim_contact(result_id, p_contact, p_messenger);
  return result_id;
end; $$;

-- Each side can access only the other participant's contact during an accepted handover.
create function public.get_request_counterparty_contact(p_claim_id uuid)
returns table(contact text, messenger text)
language sql stable security definer set search_path = '' as $$
  select case when auth.uid() = c.requester_id then p.contact else r.contact end,
         case when auth.uid() = c.requester_id then p.messenger else r.messenger end
  from public.post_claims c
  join public.posts p on p.id = c.post_id and p.user_id = c.poster_id
  left join private.requester_claim_contact r on r.claim_id = c.id
  where c.id = p_claim_id and auth.uid() in (c.poster_id, c.requester_id)
    and c.status = 'accepted' and p.status = 'active'
    and coalesce(private.is_verified_cvsu_user(), false)
    and not private.communication_blocked(c.poster_id, c.requester_id);
$$;

create function public.get_own_request_contact(p_claim_id uuid)
returns table(contact text, messenger text)
language sql stable security definer set search_path = '' as $$
  select r.contact, r.messenger from private.requester_claim_contact r
  join public.post_claims c on c.id = r.claim_id
  where c.id = p_claim_id and c.requester_id = auth.uid() and c.status in ('pending','accepted')
    and coalesce(private.is_verified_cvsu_user(), false);
$$;

revoke all on function public.set_requester_claim_contact(uuid,text,text), public.create_post_claim_with_contact(uuid,text,text,text), public.get_request_counterparty_contact(uuid), public.get_own_request_contact(uuid) from public, anon, authenticated;
grant execute on function public.set_requester_claim_contact(uuid,text,text), public.create_post_claim_with_contact(uuid,text,text,text), public.get_request_counterparty_contact(uuid), public.get_own_request_contact(uuid) to authenticated;
commit;
