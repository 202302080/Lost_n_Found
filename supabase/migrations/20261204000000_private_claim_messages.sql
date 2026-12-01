begin;

-- Contact details remain writable by the owner, but are never part of the public post projection.
revoke select on public.posts from authenticated;
grant select (id, user_id, type, item, location, description, image_path, image_paths, latitude, longitude, status, created_at, updated_at) on public.posts to authenticated;

create function public.get_own_post_contact(p_post_id uuid)
returns table(contact text, messenger text)
language sql security definer set search_path = '' stable as $$
  select p.contact, p.messenger from public.posts p
  where p.id = p_post_id and p.user_id = auth.uid()
    and coalesce(private.is_verified_cvsu_user(), false);
$$;
revoke all on function public.get_own_post_contact(uuid) from public, anon, authenticated;
grant execute on function public.get_own_post_contact(uuid) to authenticated;

create table public.claim_messages (
  id uuid primary key default gen_random_uuid(),
  claim_id uuid not null references public.post_claims(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  body text not null check (char_length(trim(body)) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index claim_messages_claim_idx on public.claim_messages(claim_id, created_at, id);
alter table public.claim_messages enable row level security;
revoke all on public.claim_messages from public, anon, authenticated;
grant select on public.claim_messages to authenticated;
create policy claim_messages_read_participants on public.claim_messages for select to authenticated
  using (coalesce(private.is_verified_cvsu_user(), false) and exists (
    select 1 from public.post_claims c where c.id = claim_id and auth.uid() in (c.poster_id, c.requester_id)
  ));

create function public.send_claim_message(p_claim_id uuid, p_body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c public.post_claims%rowtype; result_id uuid;
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if p_body is null or char_length(trim(p_body)) not between 1 and 1000 then raise exception 'Enter a message of up to 1000 characters.'; end if;
  select * into c from public.post_claims where id = p_claim_id for update;
  if not found or auth.uid() not in (c.poster_id, c.requester_id) then raise exception 'Request not found.'; end if;
  if c.status not in ('pending', 'accepted') then raise exception 'This request is closed.'; end if;
  insert into public.claim_messages (claim_id, sender_id, body) values (c.id, auth.uid(), trim(p_body)) returning id into result_id;
  return result_id;
end; $$;
revoke all on function public.send_claim_message(uuid,text) from public, anon, authenticated;
grant execute on function public.send_claim_message(uuid,text) to authenticated;
commit;
