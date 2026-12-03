begin;

alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in ('request_created','request_accepted','request_declined','request_cancelled','handover_confirmed','handover_completed','message_received','reopen_requested','reopen_accepted','reopen_declined'));

create table public.claim_reopen_requests (
  id uuid primary key default gen_random_uuid(),
  claim_id uuid not null references public.post_claims(id) on delete cascade,
  proposed_by uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create unique index claim_reopen_one_pending on public.claim_reopen_requests(claim_id) where status = 'pending';
create index claim_reopen_cooldown_idx on public.claim_reopen_requests(claim_id, proposed_by, created_at desc);
alter table public.claim_reopen_requests enable row level security;
revoke all on public.claim_reopen_requests from public, anon, authenticated;
grant select on public.claim_reopen_requests to authenticated;
create policy claim_reopen_read_participants on public.claim_reopen_requests for select to authenticated
  using (coalesce(private.is_verified_cvsu_user(), false) and exists (select 1 from public.post_claims c where c.id = claim_id and auth.uid() in (c.poster_id, c.requester_id)));

-- Only reveal the viewer's own open request and whether any handover is active.
create function public.get_post_request_state(p_post_id uuid)
returns table (own_claim_id uuid, handover_in_progress boolean)
language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if not exists (select 1 from public.posts where id = p_post_id) then raise exception 'This post is unavailable.'; end if;
  return query select
    (select c.id from public.post_claims c where c.post_id = p_post_id and c.requester_id = auth.uid() and c.status in ('pending', 'accepted') limit 1),
    exists (select 1 from public.post_claims c where c.post_id = p_post_id and c.status = 'accepted');
end; $$;

create function public.request_claim_reopen(p_claim_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c public.post_claims%rowtype; p public.posts%rowtype; post_uuid uuid; result_id uuid; target uuid;
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  -- Serialize proposals by the same person across different posts for the cooldown.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('reopen:' || auth.uid()::text, 0));
  select post_id into post_uuid from public.post_claims where id = p_claim_id;
  if post_uuid is null then raise exception 'Request not found.'; end if;
  select * into p from public.posts where id = post_uuid for update;
  select * into c from public.post_claims where id = p_claim_id for update;
  if not found or auth.uid() not in (c.poster_id, c.requester_id) then raise exception 'Request not found.'; end if;
  if c.status <> 'cancelled' then raise exception 'Only cancelled requests can be reopened.'; end if;
  if p.status <> 'active' then raise exception 'This post is no longer active.'; end if;
  if private.communication_blocked(c.poster_id, c.requester_id) then raise exception 'Communication is unavailable for this user.'; end if;
  if exists (select 1 from public.post_claims x where x.post_id = p.id and x.status = 'accepted') then raise exception 'A handover is already in progress.'; end if;
  if exists (select 1 from public.post_claims x where x.post_id = p.id and x.requester_id = c.requester_id and x.status in ('pending','accepted')) then raise exception 'An active request already exists for this item.'; end if;
  if exists (select 1 from public.claim_reopen_requests r where r.claim_id = c.id and r.status = 'pending') then raise exception 'A reopening request is already pending.'; end if;
  if exists (select 1 from public.claim_reopen_requests r join public.post_claims previous on previous.id = r.claim_id where previous.poster_id = c.poster_id and previous.requester_id = c.requester_id and r.proposed_by = auth.uid() and r.created_at > now() - interval '24 hours') then raise exception 'Please wait 24 hours before requesting to reopen again.'; end if;
  insert into public.claim_reopen_requests(claim_id, proposed_by) values (c.id, auth.uid()) returning id into result_id;
  target := case when auth.uid() = c.poster_id then c.requester_id else c.poster_id end;
  insert into public.notifications(recipient_id, claim_id, kind) values (target, c.id, 'reopen_requested');
  return result_id;
end; $$;

create function public.respond_claim_reopen(p_claim_id uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.post_claims%rowtype; p public.posts%rowtype; r public.claim_reopen_requests%rowtype; post_uuid uuid;
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if p_accept is null then raise exception 'Choose whether to accept or decline.'; end if;
  select post_id into post_uuid from public.post_claims where id = p_claim_id;
  if post_uuid is null then raise exception 'Request not found.'; end if;
  select * into p from public.posts where id = post_uuid for update;
  select * into c from public.post_claims where id = p_claim_id for update;
  if not found or auth.uid() not in (c.poster_id, c.requester_id) then raise exception 'Request not found.'; end if;
  select * into r from public.claim_reopen_requests where claim_id = c.id and status = 'pending' for update;
  if not found or r.proposed_by = auth.uid() then raise exception 'This reopening request is unavailable.'; end if;
  if not p_accept then
    update public.claim_reopen_requests set status = 'declined', resolved_at = now() where id = r.id;
    insert into public.notifications(recipient_id, claim_id, kind) values (r.proposed_by, c.id, 'reopen_declined');
    return;
  end if;
  if c.status <> 'cancelled' then raise exception 'This request is no longer cancelled.'; end if;
  if p.status <> 'active' then raise exception 'This post is no longer active.'; end if;
  if private.communication_blocked(c.poster_id, c.requester_id) then raise exception 'Communication is unavailable for this user.'; end if;
  if exists (select 1 from public.post_claims x where x.post_id = p.id and x.status = 'accepted') then raise exception 'A handover is already in progress.'; end if;
  if exists (select 1 from public.post_claims x where x.post_id = p.id and x.requester_id = c.requester_id and x.status in ('pending','accepted')) then raise exception 'An active request already exists for this item.'; end if;
  update public.claim_reopen_requests set status = 'accepted', resolved_at = now() where id = r.id;
  update public.post_claims set status = 'accepted', poster_confirmed_at = null, requester_confirmed_at = null, updated_at = now() where id = c.id;
end; $$;

create or replace function private.notify_claim_activity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare target uuid; event_kind text; actor uuid := auth.uid();
begin
  if tg_op = 'INSERT' then target := new.poster_id; event_kind := 'request_created';
  elsif new.status is distinct from old.status then
    target := case when actor = new.requester_id then new.poster_id else new.requester_id end;
    event_kind := case when old.status = 'cancelled' and new.status = 'accepted' then 'reopen_accepted' else case new.status when 'accepted' then 'request_accepted' when 'rejected' then 'request_declined' when 'cancelled' then 'request_cancelled' when 'completed' then 'handover_completed' else null end end;
  elsif (new.poster_confirmed_at is distinct from old.poster_confirmed_at) or (new.requester_confirmed_at is distinct from old.requester_confirmed_at) then
    target := case when actor = new.poster_id then new.requester_id else new.poster_id end; event_kind := 'handover_confirmed';
  end if;
  if target is not null and event_kind is not null and target is distinct from actor then insert into public.notifications(recipient_id, claim_id, kind) values (target, new.id, event_kind); end if;
  return new;
end; $$;
revoke all on function public.get_post_request_state(uuid), public.request_claim_reopen(uuid), public.respond_claim_reopen(uuid, boolean) from public, anon, authenticated;
grant execute on function public.get_post_request_state(uuid), public.request_claim_reopen(uuid), public.respond_claim_reopen(uuid, boolean) to authenticated;
commit;
