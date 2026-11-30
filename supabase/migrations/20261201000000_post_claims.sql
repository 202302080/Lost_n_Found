begin;

-- Only the claim workflow can close a post. Other editable fields stay unchanged.
revoke update (status) on public.posts from authenticated;

create table public.post_claims (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  poster_id uuid not null references public.profiles(id) on delete cascade,
  requester_id uuid not null references public.profiles(id) on delete cascade,
  details text not null check (char_length(trim(details)) between 10 and 1000),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected', 'cancelled', 'completed')),
  poster_confirmed_at timestamptz,
  requester_confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (poster_id <> requester_id)
);
create unique index claims_one_open_request_per_person on public.post_claims(post_id, requester_id) where status in ('pending','accepted');
create unique index claims_one_accepted_per_post on public.post_claims(post_id) where status = 'accepted';
create index claims_poster_idx on public.post_claims(poster_id, created_at desc);
create index claims_requester_idx on public.post_claims(requester_id, created_at desc);
alter table public.post_claims enable row level security;
revoke all on public.post_claims from public, anon, authenticated;
grant select on public.post_claims to authenticated;
create policy claims_read_participants on public.post_claims for select to authenticated
  using ((select private.is_verified_cvsu_user()) and (poster_id = (select auth.uid()) or requester_id = (select auth.uid())));

create function public.create_post_claim(p_post_id uuid, p_details text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare p public.posts%rowtype; result_id uuid;
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if p_details is null or char_length(trim(p_details)) not between 10 and 1000 then raise exception 'Enter between 10 and 1000 characters.'; end if;
  select * into p from public.posts where id = p_post_id for update;
  if not found or p.status <> 'active' then raise exception 'This post is no longer active.'; end if;
  if p.user_id = auth.uid() then raise exception 'You cannot respond to your own post.'; end if;
  if exists (select 1 from public.post_claims where post_id = p.id and status = 'accepted') then raise exception 'A handover is already in progress.'; end if;
  insert into public.post_claims (post_id, poster_id, requester_id, details)
    values (p.id, p.user_id, auth.uid(), trim(p_details)) returning id into result_id;
  return result_id;
end; $$;

create function public.transition_post_claim(p_claim_id uuid, p_action text)
returns text language plpgsql security definer set search_path = '' as $$
declare c public.post_claims%rowtype; p public.posts%rowtype; post_uuid uuid; now_at timestamptz := now();
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  -- Lock the post first in every transition so competing claims serialize.
  select post_id into post_uuid from public.post_claims where id = p_claim_id;
  if post_uuid is null then raise exception 'Request not found.'; end if;
  select * into p from public.posts where id = post_uuid for update;
  select * into c from public.post_claims where id = p_claim_id for update;
  if not found or auth.uid() not in (c.poster_id, c.requester_id) then raise exception 'Request not found.'; end if;
  if p.status <> 'active' then raise exception 'This post is no longer active.'; end if;
  if p_action = 'accept' and c.status = 'pending' and auth.uid() = c.poster_id then
    if exists (select 1 from public.post_claims where post_id = p.id and status = 'accepted') then raise exception 'A handover is already in progress.'; end if;
    update public.post_claims set status = 'accepted', updated_at = now_at where id = c.id;
    return 'accepted';
  elsif p_action = 'reject' and c.status = 'pending' and auth.uid() = c.poster_id then
    update public.post_claims set status = 'rejected', updated_at = now_at where id = c.id;
    return 'rejected';
  elsif p_action = 'cancel' and c.status in ('pending','accepted') then
    update public.post_claims set status = 'cancelled', updated_at = now_at where id = c.id;
    return 'cancelled';
  elsif p_action = 'confirm' and c.status = 'accepted' then
    if auth.uid() = c.poster_id then c.poster_confirmed_at := coalesce(c.poster_confirmed_at, now_at);
    else c.requester_confirmed_at := coalesce(c.requester_confirmed_at, now_at); end if;
    if c.poster_confirmed_at is not null and c.requester_confirmed_at is not null then
      update public.post_claims set status = 'completed', poster_confirmed_at = c.poster_confirmed_at, requester_confirmed_at = c.requester_confirmed_at, updated_at = now_at where id = c.id;
      update public.post_claims set status = 'cancelled', updated_at = now_at where post_id = p.id and status = 'pending';
      update public.posts set status = 'returned' where id = p.id;
      return 'completed';
    end if;
    update public.post_claims set poster_confirmed_at = c.poster_confirmed_at, requester_confirmed_at = c.requester_confirmed_at, updated_at = now_at where id = c.id;
    return 'accepted';
  end if;
  raise exception 'This action is not available for this request.';
end; $$;

create function public.reopen_returned_post(p_post_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  update public.posts set status = 'active' where id = p_post_id and user_id = auth.uid() and status = 'returned';
  if not found then raise exception 'Only the poster can reopen a returned post.'; end if;
end; $$;
revoke all on function public.create_post_claim(uuid,text), public.transition_post_claim(uuid,text), public.reopen_returned_post(uuid) from public, anon;
grant execute on function public.create_post_claim(uuid,text), public.transition_post_claim(uuid,text), public.reopen_returned_post(uuid) to authenticated;
commit;
