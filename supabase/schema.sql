-- Fresh-project SQL Editor setup, equivalent to the current migrations.
-- Run this OR apply the migrations, not both. This does not record migration history.
-- Configure the Auth hook and email settings separately; see supabase/README.md.

-- Fresh installation only. Configure the Auth hook and email confirmation as
-- described in supabase/README.md before allowing users to sign up.
begin;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

-- Check Auth's authoritative record, rather than editable user metadata.
-- This also denies access if an account's email is changed outside the domain.
create function private.is_verified_cvsu_user()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from auth.users u
    where u.id = (select auth.uid())
      and u.email_confirmed_at is not null
      and lower(split_part(u.email, '@', 2)) = 'cvsu.edu.ph'
      and split_part(u.email, '@', 3) = ''
  );
$$;
revoke all on function private.is_verified_cvsu_user() from public, anon;
grant execute on function private.is_verified_cvsu_user() to authenticated;

-- This hook must also be enabled in Authentication > Hooks. It runs before
-- account creation; it does not control subsequent email changes.
create function public.hook_restrict_signup_to_cvsu(event jsonb)
returns jsonb
language plpgsql stable
set search_path = ''
as $$
declare
  email text := event->'user'->>'email';
begin
  if email is null or split_part(email, '@', 1) = ''
     or lower(split_part(email, '@', 2)) <> 'cvsu.edu.ph'
     or split_part(email, '@', 3) <> '' then
    return jsonb_build_object('error', jsonb_build_object(
      'http_code', 403, 'message', 'A cvsu.edu.ph email address is required.'
    ));
  end if;
  return '{}'::jsonb;
end;
$$;
revoke all on function public.hook_restrict_signup_to_cvsu(jsonb) from public, anon, authenticated;
grant execute on function public.hook_restrict_signup_to_cvsu(jsonb) to supabase_auth_admin;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  first_name text not null default '' check (char_length(first_name) <= 80),
  last_name text not null default '' check (char_length(last_name) <= 80),
  avatar_path text check (avatar_path is null or (char_length(avatar_path) <= 1024 and split_part(avatar_path, '/', 1) = id::text)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  type text not null check (type in ('lost', 'found')),
  item text not null check (char_length(trim(item)) between 1 and 160),
  contact text not null check (char_length(trim(contact)) between 1 and 120),
  messenger text not null check (char_length(trim(messenger)) between 1 and 200),
  location text not null check (char_length(trim(location)) between 1 and 200),
  description text not null check (char_length(trim(description)) between 1 and 4000),
  image_path text check (image_path is null or (char_length(image_path) <= 1024 and split_part(image_path, '/', 1) = user_id::text)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index posts_feed_idx on public.posts (created_at desc, id desc);
create index posts_type_feed_idx on public.posts (type, created_at desc, id desc);
create index posts_user_feed_idx on public.posts (user_id, created_at desc, id desc);

create function private.touch_updated_at()
returns trigger language plpgsql set search_path = ''
as $$ begin new.updated_at := now(); return new; end; $$;
create trigger profiles_touch_updated_at before update on public.profiles
  for each row execute function private.touch_updated_at();
create trigger posts_touch_updated_at before update on public.posts
  for each row execute function private.touch_updated_at();

-- Metadata supplies display names only; it is never used for authorization.
create function private.create_profile()
returns trigger language plpgsql security definer set search_path = ''
as $$ begin
  insert into public.profiles (id, first_name, last_name)
  values (new.id, left(trim(coalesce(new.raw_user_meta_data->>'first_name', '')), 80),
          left(trim(coalesce(new.raw_user_meta_data->>'last_name', '')), 80));
  return new;
end; $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.create_profile();

alter table public.profiles enable row level security;
alter table public.posts enable row level security;
revoke all on public.profiles, public.posts from anon, authenticated;
grant select on public.profiles, public.posts to authenticated;
grant update (first_name, last_name, avatar_path) on public.profiles to authenticated;
grant insert (type, item, contact, messenger, location, description, image_path) on public.posts to authenticated;
grant update (type, item, contact, messenger, location, description, image_path) on public.posts to authenticated;
grant delete on public.posts to authenticated;

create policy profiles_read on public.profiles for select to authenticated
  using ((select private.is_verified_cvsu_user()));
create policy profiles_update_own on public.profiles for update to authenticated
  using ((select private.is_verified_cvsu_user()) and id = (select auth.uid()))
  with check ((select private.is_verified_cvsu_user()) and id = (select auth.uid()));
create policy posts_read on public.posts for select to authenticated
  using ((select private.is_verified_cvsu_user()));
create policy posts_create_own on public.posts for insert to authenticated
  with check ((select private.is_verified_cvsu_user()) and user_id = (select auth.uid()));
create policy posts_update_own on public.posts for update to authenticated
  using ((select private.is_verified_cvsu_user()) and user_id = (select auth.uid()))
  with check ((select private.is_verified_cvsu_user()) and user_id = (select auth.uid()));
create policy posts_delete_own on public.posts for delete to authenticated
  using ((select private.is_verified_cvsu_user()) and user_id = (select auth.uid()));

-- Private buckets: even reads require a verified CVSU session. Object names
-- must begin with the uploader's Auth UUID, e.g. <uuid>/<random-name>.jpg.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('avatars', 'avatars', false, 5242880, array['image/jpeg', 'image/png', 'image/webp']),
  ('post-images', 'post-images', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- Teardown deliberately preserves buckets and their files. Reuse them only
-- when their existing configuration matches the app's private-bucket policy.
do $$
begin
  if exists (
    select 1 from storage.buckets
    where id in ('avatars', 'post-images') and (
      public is distinct from false
      or name is distinct from id
      or file_size_limit is distinct from case when id = 'avatars' then 5242880 else 10485760 end
      or allowed_mime_types is distinct from array['image/jpeg', 'image/png', 'image/webp']::text[]
    )
  ) then
    raise exception 'Existing app storage buckets do not match the required private settings. Review them in Storage before rerunning.';
  end if;
end;
$$;

create policy images_read on storage.objects for select to authenticated
  using (bucket_id in ('avatars', 'post-images') and (select private.is_verified_cvsu_user()));
create policy images_insert_own on storage.objects for insert to authenticated
  with check (bucket_id in ('avatars', 'post-images') and (select private.is_verified_cvsu_user())
    and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy images_update_own on storage.objects for update to authenticated
  using (bucket_id in ('avatars', 'post-images') and (select private.is_verified_cvsu_user())
    and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id in ('avatars', 'post-images') and (select private.is_verified_cvsu_user())
    and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy images_delete_own on storage.objects for delete to authenticated
  using (bucket_id in ('avatars', 'post-images') and (select private.is_verified_cvsu_user())
    and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Post status, optional map coordinates and private reports.
alter table public.posts add column status text not null default 'active' check (status in ('active', 'returned'));
alter table public.posts add column latitude double precision;
alter table public.posts add column longitude double precision;
alter table public.posts add constraint posts_coordinates_valid check (
  (latitude is null and longitude is null) or
  (latitude is not null and longitude is not null and latitude between -90 and 90 and longitude between -180 and 180)
);
grant insert (latitude, longitude) on public.posts to authenticated;
grant update (status, latitude, longitude) on public.posts to authenticated;
create index posts_status_feed_idx on public.posts (status, created_at desc, id desc);
create table public.post_reports (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  reporter_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  reason text not null check (char_length(trim(reason)) between 5 and 1000),
  created_at timestamptz not null default now(),
  unique (post_id, reporter_id)
);
alter table public.post_reports enable row level security;
revoke all on public.post_reports from public, anon, authenticated;
grant insert (post_id, reason) on public.post_reports to authenticated;
create policy reports_create on public.post_reports for insert to authenticated
  with check ((select private.is_verified_cvsu_user()) and reporter_id = (select auth.uid())
    and exists (select 1 from public.posts p where p.id = post_id and p.user_id <> (select auth.uid())));

-- Private claim and handover workflow.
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

-- CvSU Indang campus boundary.
-- CvSU Indang campus: OpenStreetMap relation 9349270 version 9, ODbL.
create function private.is_cvsu_campus_location(lat double precision, lon double precision)
returns boolean language sql immutable set search_path = ''
as $$ select ('((120.8863044,14.1993454),(120.8861107,14.1995558),(120.8858140,14.1998468),(120.8855706,14.2001169),(120.8852805,14.2002874),(120.8849588,14.2004402),(120.8846510,14.2006337),(120.8842973,14.2009751),(120.8840331,14.2011401),(120.8841141,14.2014099),(120.8835985,14.2019742),(120.8830061,14.2025595),(120.8826840,14.2034517),(120.8825694,14.2043722),(120.8824668,14.2048105),(120.8824172,14.2049843),(120.8824439,14.2052284),(120.8825771,14.2056023),(120.8827407,14.2058877),(120.8826671,14.2065457),(120.8822091,14.2071561),(120.8816285,14.2078436),(120.8791405,14.2068498),(120.8793255,14.2066748),(120.8794743,14.2064912),(120.8794878,14.2063119),(120.8794337,14.2060976),(120.8795014,14.2058571),(120.8796638,14.2057478),(120.8798623,14.2056385),(120.8799570,14.2054898),(120.8798938,14.2052536),(120.8797495,14.2051049),(120.8797044,14.2049082),(120.8796818,14.2047070),(120.8796006,14.2045583),(120.8796322,14.2042216),(120.8797044,14.2039548),(120.8799119,14.2036968),(120.8801239,14.2034170),(120.8803043,14.2032552),(120.8806607,14.2031415),(120.8810576,14.2029665),(120.8812651,14.2026692),(120.8814366,14.2022800),(120.8814005,14.2021269),(120.8811823,14.2019516),(120.8811195,14.2018025),(120.8810748,14.2016228),(120.8810576,14.2014316),(120.8809313,14.2011692),(120.8809184,14.2011033),(120.8796426,14.2009127),(120.8796924,14.2005406),(120.8794087,14.2004742),(120.8792939,14.2004473),(120.8792190,14.2007044),(120.8778503,14.2004637),(120.8782273,14.1989441),(120.8783794,14.1983308),(120.8792730,14.1980909),(120.8794425,14.1976115),(120.8792462,14.1974989),(120.8794766,14.1971244),(120.8799323,14.1964843),(120.8800399,14.1963721),(120.8801833,14.1961001),(120.8802005,14.1958167),(120.8801642,14.1955569),(120.8802183,14.1954928),(120.8803245,14.1955368),(120.8804743,14.1955989),(120.8805317,14.1956135),(120.8805978,14.1956294),(120.8806659,14.1956445),(120.8807216,14.1956551),(120.8808374,14.1957393),(120.8808732,14.1957382),(120.8809392,14.1957361),(120.8810762,14.1957301),(120.8811105,14.1957285),(120.8813729,14.1957073),(120.8815268,14.1957004),(120.8818044,14.1957085),(120.8819032,14.1957038),(120.8819909,14.1956997),(120.8821015,14.1956903),(120.8827647,14.1956196),(120.8827297,14.1959786),(120.8830721,14.1960753),(120.8837317,14.1961027),(120.8840168,14.1960483),(120.8841204,14.1960224),(120.8845547,14.1960429),(120.8851646,14.1961918),(120.8851284,14.1962673),(120.8855040,14.1963556),(120.8854795,14.1966039),(120.8853926,14.1970022),(120.8852719,14.1975550),(120.8863637,14.1977928),(120.8864468,14.1985268),(120.8864425,14.1985515))'::pg_catalog.polygon OPERATOR(pg_catalog.@>) pg_catalog.point(lon, lat)); $$;
revoke all on function private.is_cvsu_campus_location(double precision,double precision) from public, anon;
grant execute on function private.is_cvsu_campus_location(double precision,double precision) to authenticated;
-- Preserve historical rows; all new and modified rows must satisfy this constraint.
alter table public.posts add constraint posts_campus_coordinates check
  (latitude is null or private.is_cvsu_campus_location(latitude, longitude)) not valid;


alter table public.posts add column if not exists image_paths text[] not null default '{}'::text[];
update public.posts set image_paths = array[image_path] where image_path is not null and cardinality(image_paths) = 0;

create or replace function private.valid_post_images(paths text[], owner_id uuid)
returns boolean language sql immutable set search_path = '' as $$
  select paths is not null and cardinality(paths) <= 5
    and not exists (select 1 from unnest(paths) p where p is null or char_length(p) > 1024 or split_part(p, '/', 1) <> owner_id::text)
    and cardinality(paths) = (select count(distinct p) from unnest(paths) p);
$$;
revoke all on function private.valid_post_images(text[], uuid) from public, anon;
grant execute on function private.valid_post_images(text[], uuid) to authenticated;
alter table public.posts add constraint posts_image_paths_valid check (private.valid_post_images(image_paths, user_id));

create or replace function private.sync_post_images()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if cardinality(new.image_paths) = 0 and new.image_path is not null then new.image_paths := array[new.image_path]; end if;
  elsif new.image_paths is not distinct from old.image_paths and new.image_path is distinct from old.image_path then
    new.image_paths := case when new.image_path is null then '{}'::text[] else array[new.image_path] end;
  end if;
  new.image_path := new.image_paths[1];
  return new;
end;
$$;
create trigger posts_sync_images before insert or update of image_path, image_paths on public.posts
for each row execute function private.sync_post_images();
grant insert (image_paths) on public.posts to authenticated;
grant update (image_paths) on public.posts to authenticated;

commit;


-- Private request messages and post contact protection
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


-- Chat safety, private reports and blocks
begin;

-- Only the blocking user can see or remove their own blocks.
create table public.user_blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
alter table public.user_blocks enable row level security;
revoke all on public.user_blocks from public, anon, authenticated;
grant select, insert, delete on public.user_blocks to authenticated;
create policy user_blocks_read_own on public.user_blocks for select to authenticated
  using (coalesce(private.is_verified_cvsu_user(), false) and blocker_id = auth.uid());
create policy user_blocks_create_own on public.user_blocks for insert to authenticated
  with check (coalesce(private.is_verified_cvsu_user(), false) and blocker_id = auth.uid() and blocked_id <> auth.uid());
create policy user_blocks_delete_own on public.user_blocks for delete to authenticated
  using (coalesce(private.is_verified_cvsu_user(), false) and blocker_id = auth.uid());

create function private.communication_blocked(first_id uuid, second_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.user_blocks b where (b.blocker_id = first_id and b.blocked_id = second_id) or (b.blocker_id = second_id and b.blocked_id = first_id));
$$;
revoke all on function private.communication_blocked(uuid,uuid) from public, anon, authenticated;

-- A conservative, case-insensitive word list. Match whole words to reduce false positives.
-- It is not a comprehensive harassment detector and does not rewrite historical content.
create function private.mask_chat_profanity(content text)
returns text language plpgsql immutable set search_path = '' as $$
declare result text := content; matched text[]; match_at integer;
begin
  loop
    matched := pg_catalog.regexp_match(result, '\m(f[u*]ck(s|ed|ing|er)?|sh[i1]t(s|ty)?|b[i1]tch(es)?|asshole(s)?|putang[[:space:]]*ina|puking[[:space:]]*ina|tangina|gago|gaga|ulol|tarantado|tarantada|pisti|tite|titi|burat|kantot|pakyu)\M', 'i');
    exit when matched is null;
    match_at := pg_catalog.strpos(result, matched[1]);
    result := pg_catalog.substr(result, 1, match_at - 1) || pg_catalog.repeat('*', pg_catalog.char_length(matched[1])) || pg_catalog.substr(result, match_at + pg_catalog.char_length(matched[1]));
  end loop;
  return result;
end; $$;
revoke all on function private.mask_chat_profanity(text) from public, anon, authenticated;

create or replace function public.create_post_claim(p_post_id uuid, p_details text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare p public.posts%rowtype; result_id uuid;
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if p_details is null or char_length(trim(p_details)) not between 10 and 1000 then raise exception 'Enter between 10 and 1000 characters.'; end if;
  select * into p from public.posts where id = p_post_id for update;
  if not found or p.status <> 'active' then raise exception 'This post is no longer active.'; end if;
  if p.user_id = auth.uid() then raise exception 'You cannot respond to your own post.'; end if;
  if private.communication_blocked(p.user_id, auth.uid()) then raise exception 'Communication is unavailable for this user.'; end if;
  if exists (select 1 from public.post_claims where post_id = p.id and status = 'accepted') then raise exception 'A handover is already in progress.'; end if;
  insert into public.post_claims (post_id, poster_id, requester_id, details)
    values (p.id, p.user_id, auth.uid(), private.mask_chat_profanity(trim(p_details))) returning id into result_id;
  return result_id;
end; $$;

create or replace function public.send_claim_message(p_claim_id uuid, p_body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c public.post_claims%rowtype; result_id uuid;
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if p_body is null or char_length(trim(p_body)) not between 1 and 1000 then raise exception 'Enter a message of up to 1000 characters.'; end if;
  select * into c from public.post_claims where id = p_claim_id for update;
  if not found or auth.uid() not in (c.poster_id, c.requester_id) then raise exception 'Request not found.'; end if;
  if c.status not in ('pending', 'accepted') then raise exception 'This request is closed.'; end if;
  if private.communication_blocked(c.poster_id, c.requester_id) then raise exception 'Communication is unavailable for this user.'; end if;
  insert into public.claim_messages (claim_id, sender_id, body) values (c.id, auth.uid(), private.mask_chat_profanity(trim(p_body))) returning id into result_id;
  return result_id;
end; $$;

-- Reports contain only the selected message or initial response and the reporter's reason.
create table public.chat_reports (
  id uuid primary key default gen_random_uuid(),
  claim_id uuid not null references public.post_claims(id) on delete cascade,
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  reported_user_id uuid not null references public.profiles(id) on delete cascade,
  message_id uuid references public.claim_messages(id) on delete set null,
  content_kind text not null check (content_kind in ('message', 'initial_response')),
  content_snapshot text not null,
  reason text not null check (char_length(trim(reason)) between 5 and 1000),
  created_at timestamptz not null default now()
);
alter table public.chat_reports enable row level security;
revoke all on public.chat_reports from public, anon, authenticated;

create function public.report_claim_content(p_claim_id uuid, p_message_id uuid, p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c public.post_claims%rowtype; m public.claim_messages%rowtype; target_user uuid; selected_content text; kind text; result_id uuid;
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if p_reason is null or char_length(trim(p_reason)) not between 5 and 1000 then raise exception 'Enter a reason between 5 and 1000 characters.'; end if;
  select * into c from public.post_claims where id = p_claim_id;
  if not found or auth.uid() not in (c.poster_id, c.requester_id) then raise exception 'Request not found.'; end if;
  if p_message_id is null then
    target_user := c.requester_id; selected_content := c.details; kind := 'initial_response';
  else
    select * into m from public.claim_messages where id = p_message_id and claim_id = c.id;
    if not found then raise exception 'Message not found.'; end if;
    target_user := m.sender_id; selected_content := m.body; kind := 'message';
  end if;
  if target_user = auth.uid() then raise exception 'You cannot report your own content.'; end if;
  insert into public.chat_reports (claim_id, reporter_id, reported_user_id, message_id, content_kind, content_snapshot, reason)
    values (c.id, auth.uid(), target_user, p_message_id, kind, selected_content, trim(p_reason)) returning id into result_id;
  return result_id;
end; $$;
revoke all on function public.report_claim_content(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.report_claim_content(uuid,uuid,text) to authenticated;
commit;


-- In-app notifications and push device registration
begin;

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  claim_id uuid references public.post_claims(id) on delete set null,
  kind text not null check (kind in ('request_created','request_accepted','request_declined','request_cancelled','handover_confirmed','handover_completed','message_received')),
  read_at timestamptz,
  created_at timestamptz not null default now(),
  push_status text not null default 'pending' check (push_status in ('pending','processing','sent','failed'))
);
create index notifications_recipient_created_idx on public.notifications(recipient_id, created_at desc, id desc);
create index notifications_unread_idx on public.notifications(recipient_id) where read_at is null;
alter table public.notifications enable row level security;
revoke all on public.notifications from public, anon, authenticated;
grant select (id, recipient_id, claim_id, kind, read_at, created_at) on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
create policy notifications_read_own on public.notifications for select to authenticated
  using (coalesce(private.is_verified_cvsu_user(), false) and recipient_id = auth.uid());
create policy notifications_update_own on public.notifications for update to authenticated
  using (coalesce(private.is_verified_cvsu_user(), false) and recipient_id = auth.uid())
  with check (coalesce(private.is_verified_cvsu_user(), false) and recipient_id = auth.uid());

create table public.push_devices (
  token text primary key check (length(token) between 20 and 256),
  user_id uuid not null references public.profiles(id) on delete cascade,
  updated_at timestamptz not null default now()
);
create index push_devices_user_idx on public.push_devices(user_id);
alter table public.push_devices enable row level security;
revoke all on public.push_devices from public, anon, authenticated;

create function public.register_push_device(p_token text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if p_token is null or length(p_token) not between 20 and 256 or p_token !~ '^(Expo|Exponent)PushToken\[[A-Za-z0-9_-]+\]$' then raise exception 'Invalid push token.'; end if;
  insert into public.push_devices(token, user_id) values (p_token, auth.uid())
    on conflict (token) do update set user_id = excluded.user_id, updated_at = now();
end; $$;
create function public.unregister_push_device(p_token text)
returns void language sql security definer set search_path = '' as $$
  delete from public.push_devices where token = p_token and user_id = auth.uid();
$$;
revoke all on function public.register_push_device(text), public.unregister_push_device(text) from public, anon, authenticated;
grant execute on function public.register_push_device(text), public.unregister_push_device(text) to authenticated;

create function private.notify_claim_activity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare target uuid; event_kind text; actor uuid := auth.uid();
begin
  if tg_op = 'INSERT' then target := new.poster_id; event_kind := 'request_created';
  elsif new.status is distinct from old.status then
    target := case when actor = new.requester_id then new.poster_id else new.requester_id end;
    event_kind := case new.status when 'accepted' then 'request_accepted' when 'rejected' then 'request_declined' when 'cancelled' then 'request_cancelled' when 'completed' then 'handover_completed' else null end;
  elsif (new.poster_confirmed_at is distinct from old.poster_confirmed_at) or (new.requester_confirmed_at is distinct from old.requester_confirmed_at) then
    target := case when actor = new.poster_id then new.requester_id else new.poster_id end; event_kind := 'handover_confirmed';
  end if;
  if target is not null and event_kind is not null and target is distinct from actor then
    insert into public.notifications(recipient_id, claim_id, kind) values (target, new.id, event_kind);
  end if;
  return new;
end; $$;
create trigger notify_claim_activity after insert or update on public.post_claims for each row execute function private.notify_claim_activity();

create function private.notify_claim_message()
returns trigger language plpgsql security definer set search_path = '' as $$
declare c public.post_claims%rowtype; target uuid;
begin
  select * into c from public.post_claims where id = new.claim_id;
  if not found then return new; end if;
  target := case when new.sender_id = c.poster_id then c.requester_id else c.poster_id end;
  if target is not null and target <> new.sender_id then insert into public.notifications(recipient_id, claim_id, kind) values (target, c.id, 'message_received'); end if;
  return new;
end; $$;
create trigger notify_claim_message after insert on public.claim_messages for each row execute function private.notify_claim_message();
revoke all on function private.notify_claim_activity(), private.notify_claim_message() from public, anon, authenticated;
commit;
-- The session list never returns another account's data, IP addresses, or tokens.
create or replace function public.get_my_sessions()
returns table (id uuid, user_agent text, created_at timestamptz, updated_at timestamptz, is_current boolean)
language sql security definer set search_path = ''
as $$
  select s.id, s.user_agent, s.created_at, s.updated_at,
    s.id::text = (auth.jwt() ->> 'session_id')
  from auth.sessions s
  where s.user_id = auth.uid()
    and (s.not_after is null or s.not_after > now())
  order by (s.id::text = (auth.jwt() ->> 'session_id')) desc, s.updated_at desc nulls last;
$$;
revoke all on function public.get_my_sessions() from public, anon;
grant execute on function public.get_my_sessions() to authenticated;

begin;

-- Keep rate-limit history independently of requests, which participants can delete.
create table private.claim_message_rate_events (
  sender_id uuid not null,
  claim_id uuid not null,
  sent_at timestamptz not null
);
revoke all on private.claim_message_rate_events from public, anon, authenticated;
create index claim_message_rate_events_sender_time_idx on private.claim_message_rate_events (sender_id, sent_at desc);
insert into private.claim_message_rate_events (sender_id, claim_id, sent_at)
select sender_id, claim_id, created_at from public.claim_messages where created_at > now() - interval '24 hours';

create or replace function public.send_claim_message(p_claim_id uuid, p_body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  c public.post_claims%rowtype; result_id uuid; sender uuid := auth.uid();
  current_time_at_send timestamptz; retry_at timestamptz; next_retry timestamptz;
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if p_body is null or char_length(trim(p_body)) not between 1 and 1000 then raise exception 'Enter a message of up to 1000 characters.'; end if;
  -- Serialize every send by this account, including sends to different requests.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(sender::text, 894273));
  select * into c from public.post_claims where id = p_claim_id for update;
  if not found or sender not in (c.poster_id, c.requester_id) then raise exception 'Request not found.'; end if;
  if c.status not in ('pending', 'accepted') then raise exception 'This request is closed.'; end if;
  if private.communication_blocked(c.poster_id, c.requester_id) then raise exception 'Communication is unavailable for this user.'; end if;
  current_time_at_send := pg_catalog.clock_timestamp();
  delete from private.claim_message_rate_events where sender_id = sender and sent_at <= current_time_at_send - interval '24 hours';
  select max(sent_at) + interval '5 seconds' into retry_at
    from private.claim_message_rate_events where sender_id = sender and sent_at > current_time_at_send - interval '5 seconds';
  select sent_at + interval '1 hour' into next_retry from private.claim_message_rate_events
    where sender_id = sender and claim_id = p_claim_id and sent_at > current_time_at_send - interval '1 hour'
    order by sent_at desc offset 19 limit 1;
  retry_at := greatest(retry_at, next_retry);
  select sent_at + interval '24 hours' into next_retry from private.claim_message_rate_events
    where sender_id = sender and sent_at > current_time_at_send - interval '24 hours'
    order by sent_at desc offset 59 limit 1;
  retry_at := greatest(retry_at, next_retry);
  if retry_at is not null then
    raise exception using message = 'MESSAGE_RATE_LIMIT', detail = greatest(1, ceil(extract(epoch from (retry_at - current_time_at_send)))::integer)::text;
  end if;
  insert into public.claim_messages (claim_id, sender_id, body) values (c.id, sender, private.mask_chat_profanity(trim(p_body))) returning id into result_id;
  insert into private.claim_message_rate_events (sender_id, claim_id, sent_at) values (sender, c.id, current_time_at_send);
  return result_id;
end; $$;

-- Realtime still applies the existing participant-only row security policy.
do $$ begin
  if exists (select 1 from pg_catalog.pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_catalog.pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'claim_messages') then
    alter publication supabase_realtime add table public.claim_messages;
  end if;
end $$;
commit;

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

-- BEGIN MIGRATION 20261210000000_secure_handover.sql
begin;

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- Existing partial confirmations predate code verification and must start again.
alter table public.post_claims disable trigger notify_claim_activity;
update public.post_claims set poster_confirmed_at = null, requester_confirmed_at = null
  where status = 'accepted' and (poster_confirmed_at is not null or requester_confirmed_at is not null);
alter table public.post_claims enable trigger notify_claim_activity;

create table private.handover_codes (
  claim_id uuid primary key references public.post_claims(id) on delete cascade,
  recipient_id uuid not null,
  salt text not null,
  code_hash bytea not null,
  token_hash bytea not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  verified_at timestamptz
);
create table private.handover_attempts (actor_id uuid not null, attempted_at timestamptz not null default now());
create index handover_attempts_actor_time on private.handover_attempts(actor_id, attempted_at desc);
create table private.handover_issuance (actor_id uuid not null, issued_at timestamptz not null default now());
create index handover_issuance_actor_time on private.handover_issuance(actor_id, issued_at desc);
revoke all on private.handover_codes, private.handover_attempts, private.handover_issuance from public, anon, authenticated;

-- Retain the existing transition logic for non-confirm actions, inaccessible to clients.
alter function public.transition_post_claim(uuid,text) rename to transition_post_claim_legacy;
revoke all on function public.transition_post_claim_legacy(uuid,text) from public, anon, authenticated;
create function public.transition_post_claim(p_claim_id uuid, p_action text)
returns text language plpgsql security definer set search_path = '' as $$
begin
  if p_action = 'confirm' then raise exception 'Use the secure handover confirmation.'; end if;
  return public.transition_post_claim_legacy(p_claim_id, p_action);
end; $$;

create function public.generate_handover_code(p_claim_id uuid)
returns table (code text, token text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare c public.post_claims%rowtype; p public.posts%rowtype; post_uuid uuid; recipient uuid; secret text; random_code text; random_token text; expiry timestamptz; t timestamptz := clock_timestamp();
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('handover-issue:' || auth.uid()::text, 0));
  select post_id into post_uuid from public.post_claims where id = p_claim_id;
  if post_uuid is null then raise exception 'Request not found.'; end if;
  select * into p from public.posts where id = post_uuid for update;
  select * into c from public.post_claims where id = p_claim_id for update;
  recipient := case when p.type = 'lost' then c.poster_id else c.requester_id end;
  if c.status <> 'accepted' or p.status <> 'active' or auth.uid() <> recipient then raise exception 'This handover is unavailable.'; end if;
  if c.poster_confirmed_at is not null or c.requester_confirmed_at is not null then raise exception 'The handover has already been verified.'; end if;
  delete from private.handover_issuance where actor_id = auth.uid() and issued_at < t - interval '1 hour';
  if exists (select 1 from private.handover_issuance where actor_id = auth.uid() and issued_at > t - interval '30 seconds') or
    (select count(*) from private.handover_issuance where actor_id = auth.uid()) >= 5 then raise exception 'Please wait before generating another handover code.'; end if;
  secret := gen_random_uuid()::text || gen_random_uuid()::text;
  random_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  random_code := lpad(((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::bigint % 1000000)::text), 6, '0');
  expiry := t + interval '10 minutes';
  insert into private.handover_codes(claim_id, recipient_id, salt, code_hash, token_hash, created_at, expires_at, verified_at)
    values (c.id, recipient, secret, extensions.digest(secret || random_code, 'sha256'), extensions.digest(secret || random_token, 'sha256'), t, expiry, null)
    on conflict (claim_id) do update set recipient_id = excluded.recipient_id, salt = excluded.salt, code_hash = excluded.code_hash, token_hash = excluded.token_hash, created_at = excluded.created_at, expires_at = excluded.expires_at, verified_at = null;
  insert into private.handover_issuance(actor_id, issued_at) values (auth.uid(), t);
  return query select random_code, random_token, expiry;
end; $$;

create function public.verify_handover_code(p_claim_id uuid, p_code text default null, p_token text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare c public.post_claims%rowtype; p public.posts%rowtype; h private.handover_codes%rowtype; post_uuid uuid; recipient uuid; t timestamptz := clock_timestamp(); valid boolean;
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('handover-attempt:' || auth.uid()::text, 0));
  select post_id into post_uuid from public.post_claims where id = p_claim_id;
  if post_uuid is null then raise exception 'Request not found.'; end if;
  select * into p from public.posts where id = post_uuid for update;
  select * into c from public.post_claims where id = p_claim_id for update;
  recipient := case when p.type = 'lost' then c.poster_id else c.requester_id end;
  if c.status <> 'accepted' or p.status <> 'active' or auth.uid() not in (c.poster_id, c.requester_id) or auth.uid() = recipient then raise exception 'This handover is unavailable.'; end if;
  delete from private.handover_attempts where actor_id = auth.uid() and attempted_at < t - interval '10 minutes';
  if (select count(*) from private.handover_attempts where actor_id = auth.uid()) >= 5 then return 'rate_limited'; end if;
  select * into h from private.handover_codes where claim_id = c.id for update;
  if not found or h.expires_at <= t or h.verified_at is not null then return 'expired'; end if;
  valid := (p_code ~ '^[0-9]{6}$' and p_token is null and extensions.digest(h.salt || p_code, 'sha256') = h.code_hash)
    or (p_token ~ '^[0-9a-f]{64}$' and p_code is null and extensions.digest(h.salt || p_token, 'sha256') = h.token_hash);
  if not coalesce(valid, false) then insert into private.handover_attempts(actor_id, attempted_at) values (auth.uid(), t); return 'invalid'; end if;
  update private.handover_codes set verified_at = t where claim_id = c.id;
  perform public.transition_post_claim_legacy(c.id, 'confirm');
  return 'verified';
end; $$;

create function public.complete_handover(p_claim_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare c public.post_claims%rowtype; p public.posts%rowtype; post_uuid uuid; recipient uuid;
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  select post_id into post_uuid from public.post_claims where id = p_claim_id;
  if post_uuid is null then raise exception 'Request not found.'; end if;
  select * into p from public.posts where id = post_uuid for update;
  select * into c from public.post_claims where id = p_claim_id for update;
  recipient := case when p.type = 'lost' then c.poster_id else c.requester_id end;
  if c.status <> 'accepted' or p.status <> 'active' or auth.uid() <> recipient or not exists (select 1 from private.handover_codes where claim_id = c.id and recipient_id = recipient and verified_at is not null) then raise exception 'This handover is unavailable.'; end if;
  return public.transition_post_claim_legacy(c.id, 'confirm');
end; $$;

create function private.clear_handover_code() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status <> 'accepted' then delete from private.handover_codes where claim_id = new.id; end if;
  return new;
end; $$;
create trigger clear_handover_code after update of status on public.post_claims for each row execute function private.clear_handover_code();
revoke all on function private.clear_handover_code() from public, anon, authenticated;
revoke all on function public.transition_post_claim(uuid,text), public.generate_handover_code(uuid), public.verify_handover_code(uuid,text,text), public.complete_handover(uuid) from public, anon;
grant execute on function public.transition_post_claim(uuid,text), public.generate_handover_code(uuid), public.verify_handover_code(uuid,text,text), public.complete_handover(uuid) to authenticated;

do $$ begin
  if exists (select 1 from pg_catalog.pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_catalog.pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'post_claims') then
    alter publication supabase_realtime add table public.post_claims;
  end if;
end $$;
commit;
-- END MIGRATION 20261210000000_secure_handover.sql

-- BEGIN MIGRATION 20261211000000_accepted_request_contact.sql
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
-- END MIGRATION 20261211000000_accepted_request_contact.sql

-- BEGIN MIGRATION 20261212000000_requester_contact.sql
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
-- END MIGRATION 20261212000000_requester_contact.sql

-- BEGIN MIGRATION 20261213000000_handover_code_lifetime.sql
begin;

-- Keep issuance history separate from the code so cancellation cannot reset the cooldown.
alter table private.handover_issuance add column claim_id uuid references public.post_claims(id) on delete cascade;
update private.handover_issuance i set claim_id = h.claim_id
  from private.handover_codes h where i.actor_id = h.recipient_id and i.issued_at = h.created_at;
create index handover_issuance_claim_time on private.handover_issuance(claim_id, issued_at desc);

create function public.get_handover_code_status(p_claim_id uuid)
returns table(expires_at timestamptz, next_available_at timestamptz, verified boolean, server_time timestamptz)
language plpgsql security definer set search_path = '' as $$
declare c public.post_claims%rowtype; p public.posts%rowtype; recipient uuid; h private.handover_codes%rowtype; next_issue timestamptz; t timestamptz := clock_timestamp();
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  select * into c from public.post_claims where id = p_claim_id;
  if not found then raise exception 'This handover is unavailable.'; end if;
  select * into p from public.posts where id = c.post_id;
  recipient := case when p.type = 'lost' then c.poster_id else c.requester_id end;
  if c.status <> 'accepted' or p.status <> 'active' or auth.uid() <> recipient then raise exception 'This handover is unavailable.'; end if;
  select * into h from private.handover_codes where claim_id = c.id;
  select max(i.issued_at) + interval '15 minutes' into next_issue from private.handover_issuance i where i.claim_id = c.id;
  -- Older active codes are included even if their issuance history predates this migration.
  next_issue := greatest(next_issue, h.expires_at + interval '5 minutes');
  return query select h.expires_at, next_issue, h.verified_at is not null, t;
end; $$;

create or replace function public.generate_handover_code(p_claim_id uuid)
returns table (code text, token text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare c public.post_claims%rowtype; p public.posts%rowtype; h private.handover_codes%rowtype; post_uuid uuid; recipient uuid; secret text; random_code text; random_token text; expiry timestamptz; next_issue timestamptz; t timestamptz := clock_timestamp();
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('handover-issue:' || auth.uid()::text, 0));
  select post_id into post_uuid from public.post_claims where id = p_claim_id;
  if post_uuid is null then raise exception 'Request not found.'; end if;
  select * into p from public.posts where id = post_uuid for update;
  select * into c from public.post_claims where id = p_claim_id for update;
  if not found then raise exception 'This handover is unavailable.'; end if;
  recipient := case when p.type = 'lost' then c.poster_id else c.requester_id end;
  if c.status <> 'accepted' or p.status <> 'active' or auth.uid() <> recipient then raise exception 'This handover is unavailable.'; end if;
  if c.poster_confirmed_at is not null or c.requester_confirmed_at is not null then raise exception 'The handover has already been verified.'; end if;
  select * into h from private.handover_codes where claim_id = c.id for update;
  select max(i.issued_at) + interval '15 minutes' into next_issue from private.handover_issuance i where i.claim_id = c.id;
  next_issue := greatest(next_issue, h.expires_at + interval '5 minutes');
  if next_issue > t then raise exception 'HANDOVER_CODE_WAIT'; end if;
  delete from private.handover_issuance where actor_id = auth.uid() and issued_at < t - interval '1 hour';
  if exists (select 1 from private.handover_issuance where actor_id = auth.uid() and issued_at > t - interval '30 seconds') or
    (select count(*) from private.handover_issuance where actor_id = auth.uid()) >= 5 then raise exception 'Please wait before generating another handover code.'; end if;
  secret := gen_random_uuid()::text || gen_random_uuid()::text;
  random_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  random_code := lpad(((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::bigint % 1000000)::text), 6, '0');
  expiry := t + interval '10 minutes';
  insert into private.handover_codes(claim_id, recipient_id, salt, code_hash, token_hash, created_at, expires_at, verified_at)
    values (c.id, recipient, secret, extensions.digest(secret || random_code, 'sha256'), extensions.digest(secret || random_token, 'sha256'), t, expiry, null)
    on conflict (claim_id) do update set recipient_id = excluded.recipient_id, salt = excluded.salt, code_hash = excluded.code_hash, token_hash = excluded.token_hash, created_at = excluded.created_at, expires_at = excluded.expires_at, verified_at = null;
  insert into private.handover_issuance(actor_id, claim_id, issued_at) values (auth.uid(), c.id, t);
  return query select random_code, random_token, expiry;
end; $$;

revoke all on function public.get_handover_code_status(uuid) from public, anon, authenticated;
grant execute on function public.get_handover_code_status(uuid) to authenticated;
commit;
-- END MIGRATION 20261213000000_handover_code_lifetime.sql

-- BEGIN MIGRATION 20261214000000_report_foundation.sql
begin;

alter table public.chat_reports add column category text not null default 'unspecified'
  check (category in ('unspecified', 'fraud', 'harassment', 'inappropriate', 'spam', 'other'));
alter table public.chat_reports add column review_status text not null default 'submitted'
  check (review_status in ('submitted', 'in_review', 'resolved'));

-- Reserved for a future trusted moderation service. No app client can write replies.
create table private.chat_report_replies (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.chat_reports(id) on delete cascade,
  author_id uuid not null references auth.users(id),
  message text not null check (char_length(trim(message)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index chat_report_replies_report_time on private.chat_report_replies(report_id, created_at desc, id desc);
revoke all on private.chat_report_replies from public, anon, authenticated;

-- Reuse the existing participant and self-report checks, then classify atomically.
create function public.report_claim_content_categorized(p_claim_id uuid, p_message_id uuid, p_reason text, p_category text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare report_id uuid;
begin
  if p_category is null or p_category not in ('fraud', 'harassment', 'inappropriate', 'spam', 'other') then raise exception 'Choose a report category.'; end if;
  report_id := public.report_claim_content(p_claim_id, p_message_id, p_reason);
  update public.chat_reports set category = p_category where id = report_id;
  return report_id;
end; $$;

-- Reporters may view only their own reports and any eventual trusted reply.
create function public.list_my_chat_reports(p_offset integer default 0)
returns table(id uuid, content_kind text, category text, reason text, review_status text, created_at timestamptz, reply text, replied_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if p_offset is null or p_offset < 0 or p_offset > 100000 then raise exception 'Invalid report offset.'; end if;
  return query select r.id, r.content_kind, r.category, r.reason, r.review_status, r.created_at, response.message, response.created_at
    from public.chat_reports r
    left join lateral (select x.message, x.created_at from private.chat_report_replies x where x.report_id = r.id order by x.created_at desc, x.id desc limit 1) response on true
    where r.reporter_id = auth.uid()
    order by r.created_at desc, r.id desc limit 30 offset p_offset;
end; $$;

revoke all on function public.report_claim_content_categorized(uuid,uuid,text,text), public.list_my_chat_reports(integer) from public, anon, authenticated;
grant execute on function public.report_claim_content_categorized(uuid,uuid,text,text), public.list_my_chat_reports(integer) to authenticated;
commit;
-- END MIGRATION 20261214000000_report_foundation.sql

-- BEGIN MIGRATION 20261215000000_safety_and_appeals.sql
begin;

-- Serialize blocking and sensitive handover actions for the same pair.
create function private.lock_user_pair(a uuid, b uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('safety:' || least(a,b)::text || ':' || greatest(a,b)::text, 0));
end; $$;
create function private.lock_block_pair() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then perform private.lock_user_pair(old.blocker_id,old.blocked_id); return old; end if;
  perform private.lock_user_pair(new.blocker_id,new.blocked_id); return new;
end; $$;
create trigger lock_block_pair before insert or delete on public.user_blocks for each row execute function private.lock_block_pair();
create function private.notify_claim_safety_change() returns trigger language plpgsql security definer set search_path = '' as $$
declare a uuid; b uuid;
begin
  if tg_op = 'DELETE' then a := old.blocker_id; b := old.blocked_id; else a := new.blocker_id; b := new.blocked_id; end if;
  if tg_op = 'INSERT' then
    delete from private.handover_codes h using public.post_claims c where h.claim_id = c.id and h.verified_at is null and c.status = 'accepted' and ((c.poster_id=a and c.requester_id=b) or (c.poster_id=b and c.requester_id=a));
  end if;
  update public.post_claims set updated_at = now() where status in ('pending','accepted') and ((poster_id=a and requester_id=b) or (poster_id=b and requester_id=a));
  if tg_op = 'DELETE' then return old; end if;
  return new;
end; $$;
create trigger notify_claim_safety_change after insert or delete on public.user_blocks for each row execute function private.notify_claim_safety_change();
create function private.require_safe_claim(p_claim_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare c public.post_claims%rowtype;
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  select * into c from public.post_claims where id = p_claim_id;
  if not found or auth.uid() not in (c.poster_id,c.requester_id) then raise exception 'Request not found.'; end if;
  perform private.lock_user_pair(c.poster_id,c.requester_id);
  if private.communication_blocked(c.poster_id,c.requester_id) then raise exception 'Communication is unavailable for this user.'; end if;
end; $$;
create function public.get_claim_safety_state(p_claim_id uuid) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare c public.post_claims%rowtype;
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  select * into c from public.post_claims where id = p_claim_id;
  if not found or auth.uid() not in (c.poster_id,c.requester_id) then raise exception 'Request not found.'; end if;
  return private.communication_blocked(c.poster_id,c.requester_id);
end; $$;

create function private.require_safe_post(p_post_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare owner_id uuid;
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  select user_id into owner_id from public.posts where id = p_post_id;
  if owner_id is null then raise exception 'This post is no longer active.'; end if;
  perform private.lock_user_pair(owner_id,auth.uid());
  if private.communication_blocked(owner_id,auth.uid()) then raise exception 'Communication is unavailable for this user.'; end if;
end; $$;
alter function public.create_post_claim(uuid,text) rename to create_post_claim_unguarded;
alter function public.send_claim_message(uuid,text) rename to send_claim_message_unguarded;
alter function public.request_claim_reopen(uuid) rename to request_claim_reopen_unguarded;
revoke all on function public.create_post_claim_unguarded(uuid,text), public.send_claim_message_unguarded(uuid,text), public.request_claim_reopen_unguarded(uuid) from public,anon,authenticated;
create function public.create_post_claim(p_post_id uuid,p_details text) returns uuid language plpgsql security definer set search_path = '' as $$
begin perform private.require_safe_post(p_post_id); return public.create_post_claim_unguarded(p_post_id,p_details); end; $$;
create or replace function public.create_post_claim_with_contact(p_post_id uuid,p_details text,p_contact text,p_messenger text) returns uuid language plpgsql security definer set search_path = '' as $$
declare result_id uuid;
begin result_id := public.create_post_claim(p_post_id,p_details); perform public.set_requester_claim_contact(result_id,p_contact,p_messenger); return result_id; end; $$;
create function public.send_claim_message(p_claim_id uuid,p_body text) returns uuid language plpgsql security definer set search_path = '' as $$
begin perform private.require_safe_claim(p_claim_id); return public.send_claim_message_unguarded(p_claim_id,p_body); end; $$;
create function public.request_claim_reopen(p_claim_id uuid) returns uuid language plpgsql security definer set search_path = '' as $$
begin perform private.require_safe_claim(p_claim_id); return public.request_claim_reopen_unguarded(p_claim_id); end; $$;

create or replace function public.transition_post_claim(p_claim_id uuid, p_action text) returns text language plpgsql security definer set search_path = '' as $$
begin
  if p_action = 'confirm' then raise exception 'Use the secure handover confirmation.'; end if;
  if p_action = 'accept' then perform private.require_safe_claim(p_claim_id); end if;
  return public.transition_post_claim_legacy(p_claim_id,p_action);
end; $$;

alter function public.generate_handover_code(uuid) rename to generate_handover_code_unguarded;
alter function public.verify_handover_code(uuid,text,text) rename to verify_handover_code_unguarded;
alter function public.complete_handover(uuid) rename to complete_handover_unguarded;
alter function public.get_handover_code_status(uuid) rename to get_handover_code_status_unguarded;
alter function public.respond_claim_reopen(uuid,boolean) rename to respond_claim_reopen_unguarded;
revoke all on function public.generate_handover_code_unguarded(uuid), public.verify_handover_code_unguarded(uuid,text,text), public.complete_handover_unguarded(uuid), public.get_handover_code_status_unguarded(uuid), public.respond_claim_reopen_unguarded(uuid,boolean) from public, anon, authenticated;
create function public.generate_handover_code(p_claim_id uuid) returns table(code text, token text, expires_at timestamptz) language plpgsql security definer set search_path = '' as $$
begin perform private.require_safe_claim(p_claim_id); return query select * from public.generate_handover_code_unguarded(p_claim_id); end; $$;
create function public.verify_handover_code(p_claim_id uuid, p_code text default null, p_token text default null) returns text language plpgsql security definer set search_path = '' as $$
begin perform private.require_safe_claim(p_claim_id); return public.verify_handover_code_unguarded(p_claim_id,p_code,p_token); end; $$;
create function public.complete_handover(p_claim_id uuid) returns text language plpgsql security definer set search_path = '' as $$
begin perform private.require_safe_claim(p_claim_id); return public.complete_handover_unguarded(p_claim_id); end; $$;
create function public.get_handover_code_status(p_claim_id uuid) returns table(expires_at timestamptz,next_available_at timestamptz,verified boolean,server_time timestamptz) language plpgsql security definer set search_path = '' as $$
begin perform private.require_safe_claim(p_claim_id); return query select * from public.get_handover_code_status_unguarded(p_claim_id); end; $$;
create function public.respond_claim_reopen(p_claim_id uuid,p_accept boolean) returns void language plpgsql security definer set search_path = '' as $$
begin if p_accept then perform private.require_safe_claim(p_claim_id); end if; perform public.respond_claim_reopen_unguarded(p_claim_id,p_accept); end; $$;

-- Limits cover direct inserts as well as RPCs. Events survive deletion of the source row.
create table private.safety_rate_events(actor_id uuid not null, kind text not null, created_at timestamptz not null default clock_timestamp());
create index safety_rate_events_actor_time on private.safety_rate_events(actor_id,kind,created_at desc);
revoke all on private.safety_rate_events from public,anon,authenticated;
create function private.enforce_safety_rate() returns trigger language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid(); k text; t timestamptz := clock_timestamp(); daily integer; hourly integer; retry_at timestamptz; hourly_retry timestamptz;
begin
  if actor is null then return new; end if;
  k := case tg_table_name when 'posts' then 'post' when 'post_claims' then 'request' when 'handover_appeals' then 'appeal' else 'report' end;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('safety-rate:' || actor::text || ':' || k,0));
  delete from private.safety_rate_events where actor_id = actor and kind = k and created_at < t - interval '24 hours';
  select count(*) into daily from private.safety_rate_events where actor_id = actor and kind = k;
  select count(*) into hourly from private.safety_rate_events where actor_id = actor and kind = k and created_at > t - interval '1 hour';
  if (k = 'post' and daily >= 5) or (k = 'request' and daily >= 30) or (k = 'report' and daily >= 10) or (k = 'appeal' and daily >= 5) then
    select min(created_at) + interval '24 hours' into retry_at from private.safety_rate_events where actor_id=actor and kind=k;
  end if;
  if k = 'request' and hourly >= 10 then
    select min(created_at) + interval '1 hour' into hourly_retry from private.safety_rate_events where actor_id=actor and kind=k and created_at > t - interval '1 hour';
    retry_at := greatest(retry_at,hourly_retry);
  end if;
  if retry_at is not null then raise exception using message = 'SAFETY_RATE_LIMIT', detail = greatest(1,ceil(extract(epoch from (retry_at-t)))::integer)::text; end if;
  if tg_table_name = 'chat_reports' then
    if exists (select 1 from public.chat_reports r where r.reporter_id = actor and ((new.content_kind = 'initial_response' and r.claim_id = new.claim_id and r.content_kind = 'initial_response') or (new.content_kind = 'message' and r.message_id = new.message_id and r.content_kind = 'message'))) then raise exception 'REPORT_ALREADY_SUBMITTED'; end if;
  end if;
  insert into private.safety_rate_events(actor_id,kind,created_at) values(actor,k,t);
  return new;
end; $$;
create trigger safety_limit_post before insert on public.posts for each row execute function private.enforce_safety_rate();
create trigger safety_limit_request before insert on public.post_claims for each row execute function private.enforce_safety_rate();
create trigger safety_limit_post_report before insert on public.post_reports for each row execute function private.enforce_safety_rate();
create trigger safety_limit_chat_report before insert on public.chat_reports for each row execute function private.enforce_safety_rate();

-- A participant may request review without revealing whether anyone blocked or reported them.
create table private.handover_appeals (
  id uuid primary key default gen_random_uuid(), claim_id uuid not null references public.post_claims(id) on delete cascade,
  requester_id uuid not null references public.profiles(id) on delete cascade,
  explanation text not null check(char_length(trim(explanation)) between 20 and 1000),
  status text not null default 'submitted' check(status in ('submitted','in_review','resolved')),
  created_at timestamptz not null default now()
);
create unique index handover_appeal_one_open on private.handover_appeals(claim_id,requester_id) where status in ('submitted','in_review');
revoke all on private.handover_appeals from public,anon,authenticated;
create trigger safety_limit_appeal before insert on private.handover_appeals for each row execute function private.enforce_safety_rate();
create function public.request_handover_review(p_claim_id uuid,p_explanation text) returns uuid language plpgsql security definer set search_path = '' as $$
declare c public.post_claims%rowtype; result uuid;
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if p_explanation is null or char_length(trim(p_explanation)) not between 20 and 1000 then raise exception 'Explain your concern in 20 to 1000 characters.'; end if;
  select * into c from public.post_claims where id = p_claim_id;
  if not found or auth.uid() not in (c.poster_id,c.requester_id) then raise exception 'Request not found.'; end if;
  insert into private.handover_appeals(claim_id,requester_id,explanation) values(c.id,auth.uid(),trim(p_explanation)) returning id into result;
  return result;
end; $$;
create function public.list_my_handover_reviews() returns table(id uuid,claim_id uuid,explanation text,status text,created_at timestamptz) language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  return query select a.id,a.claim_id,a.explanation,a.status,a.created_at from private.handover_appeals a where a.requester_id = auth.uid() order by a.created_at desc,a.id desc limit 100;
end; $$;
revoke all on function private.lock_user_pair(uuid,uuid), private.lock_block_pair(), private.notify_claim_safety_change(), private.require_safe_claim(uuid), private.require_safe_post(uuid), private.enforce_safety_rate() from public,anon,authenticated;
revoke all on function public.create_post_claim(uuid,text), public.send_claim_message(uuid,text), public.request_claim_reopen(uuid), public.get_claim_safety_state(uuid), public.generate_handover_code(uuid), public.verify_handover_code(uuid,text,text), public.complete_handover(uuid), public.get_handover_code_status(uuid), public.respond_claim_reopen(uuid,boolean), public.request_handover_review(uuid,text), public.list_my_handover_reviews() from public,anon,authenticated;
grant execute on function public.create_post_claim(uuid,text), public.send_claim_message(uuid,text), public.request_claim_reopen(uuid), public.get_claim_safety_state(uuid), public.generate_handover_code(uuid), public.verify_handover_code(uuid,text,text), public.complete_handover(uuid), public.get_handover_code_status(uuid), public.respond_claim_reopen(uuid,boolean), public.request_handover_review(uuid,text), public.list_my_handover_reviews() to authenticated;
commit;
-- END MIGRATION 20261215000000_safety_and_appeals.sql

-- BEGIN MIGRATION 20261216000000_admin_foundation.sql
begin;

-- Two roles only: administrators and regular users. Administrators are seeded
-- through the SQL Editor; the app never grants itself privileges.

-- Account restrictions are enforced by policies and write RPCs, not by the app.
create table private.account_restrictions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('warning', 'limited', 'suspended')),
  reason text not null check (char_length(trim(reason)) between 5 and 1000),
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  revoked_at timestamptz,
  revoked_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index account_restrictions_user_active on private.account_restrictions(user_id, kind)
  where revoked_at is null;
revoke all on private.account_restrictions from public, anon, authenticated;

create function private.account_restriction_level(p_user_id uuid)
returns text language sql stable security definer set search_path = '' as $$
  select case
    when exists (
      select 1 from private.account_restrictions r
      where r.user_id = p_user_id and r.kind = 'suspended' and r.revoked_at is null
        and r.starts_at <= now() and (r.ends_at is null or r.ends_at > now())
    ) then 'suspended'
    when exists (
      select 1 from private.account_restrictions r
      where r.user_id = p_user_id and r.kind = 'limited' and r.revoked_at is null
        and r.starts_at <= now() and (r.ends_at is null or r.ends_at > now())
    ) then 'limited'
    else 'none'
  end;
$$;
revoke all on function private.account_restriction_level(uuid) from public, anon, authenticated;

create function private.is_account_limited()
returns boolean language sql stable security definer set search_path = '' as $$
  select private.account_restriction_level((select auth.uid())) in ('limited', 'suspended');
$$;
revoke all on function private.is_account_limited() from public, anon, authenticated;
grant execute on function private.is_account_limited() to authenticated;

create function private.is_account_suspended()
returns boolean language sql stable security definer set search_path = '' as $$
  select private.account_restriction_level((select auth.uid())) = 'suspended';
$$;
revoke all on function private.is_account_suspended() from public, anon, authenticated;
grant execute on function private.is_account_suspended() to authenticated;

create table private.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  granted_by uuid references auth.users(id) on delete set null,
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid references auth.users(id) on delete set null
);
revoke all on private.admin_users from public, anon, authenticated;

create function private.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.is_verified_cvsu_user(), false)
    and not coalesce(private.is_account_suspended(), false)
    and exists (
      select 1 from private.admin_users a
      where a.user_id = (select auth.uid()) and a.revoked_at is null
    );
$$;
revoke all on function private.is_admin() from public, anon, authenticated;

create function public.get_my_admin_status()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.is_admin(), false);
$$;
revoke all on function public.get_my_admin_status() from public, anon, authenticated;
grant execute on function public.get_my_admin_status() to authenticated;

-- One queue item for post reports, chat reports and handover appeal requests.
create table private.moderation_cases (
  id uuid primary key default gen_random_uuid(),
  source_kind text not null check (source_kind in ('post_report', 'chat_report', 'handover_appeal')),
  post_report_id uuid unique references public.post_reports(id) on delete cascade,
  chat_report_id uuid unique references public.chat_reports(id) on delete cascade,
  handover_appeal_id uuid unique references private.handover_appeals(id) on delete cascade,
  post_id uuid references public.posts(id) on delete set null,
  claim_id uuid references public.post_claims(id) on delete set null,
  reporter_id uuid references public.profiles(id) on delete set null,
  reported_user_id uuid references public.profiles(id) on delete set null,
  status text not null default 'submitted' check (status in ('submitted', 'in_review', 'resolved')),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  outcome text check (outcome in ('no_action', 'information_provided', 'content_hidden', 'account_restricted', 'account_suspended', 'escalated', 'duplicate', 'other')),
  version integer not null default 0 check (version >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references auth.users(id) on delete set null,
  check (
    (source_kind = 'post_report' and post_report_id is not null and chat_report_id is null and handover_appeal_id is null) or
    (source_kind = 'chat_report' and chat_report_id is not null and post_report_id is null and handover_appeal_id is null) or
    (source_kind = 'handover_appeal' and handover_appeal_id is not null and post_report_id is null and chat_report_id is null)
  )
);
create index moderation_cases_queue_idx on private.moderation_cases(status, priority, created_at desc, id desc);
create index moderation_cases_claim_idx on private.moderation_cases(claim_id, created_at desc);
create index moderation_cases_post_idx on private.moderation_cases(post_id, created_at desc);
create index moderation_cases_reporter_idx on private.moderation_cases(reporter_id, created_at desc);
create index moderation_cases_reported_idx on private.moderation_cases(reported_user_id, created_at desc);
revoke all on private.moderation_cases from public, anon, authenticated;
create trigger moderation_cases_touch_updated_at before update on private.moderation_cases
  for each row execute function private.touch_updated_at();

create table private.moderation_comments (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references private.moderation_cases(id) on delete cascade,
  author_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(trim(body)) between 1 and 4000),
  visibility text not null check (visibility in ('internal', 'reporter')),
  created_at timestamptz not null default now()
);
create index moderation_comments_case_time on private.moderation_comments(case_id, created_at, id);
revoke all on private.moderation_comments from public, anon, authenticated;

create table private.admin_audit_log (
  id bigserial primary key,
  actor_id uuid,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  case_id uuid,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index admin_audit_case_time on private.admin_audit_log(case_id, created_at, id);
create index admin_audit_entity_time on private.admin_audit_log(entity_type, entity_id, created_at desc);
revoke all on private.admin_audit_log from public, anon, authenticated;

create table private.moderation_evidence (
  id uuid primary key default gen_random_uuid(),
  case_id uuid references private.moderation_cases(id) on delete set null,
  content_kind text not null check (content_kind in ('post', 'claim_message', 'claim_details')),
  content_id uuid,
  snapshot jsonb not null,
  restored_at timestamptz,
  restored_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index moderation_evidence_case on private.moderation_evidence(case_id, created_at desc);
revoke all on private.moderation_evidence from public, anon, authenticated;

-- Hidden content is removed from normal reads. The original is kept in
-- moderation_evidence before any destructive change.
alter table public.posts add column hidden_at timestamptz;
alter table public.posts add column hidden_by uuid references auth.users(id) on delete set null;
alter table public.posts add column hidden_reason text check (hidden_reason is null or char_length(trim(hidden_reason)) between 5 and 1000);
alter table public.claim_messages add column hidden_at timestamptz;
alter table public.claim_messages add column hidden_by uuid references auth.users(id) on delete set null;
alter table public.claim_messages add column hidden_reason text check (hidden_reason is null or char_length(trim(hidden_reason)) between 5 and 1000);
alter table public.post_claims add column details_hidden_at timestamptz;
alter table public.post_claims add column details_hidden_by uuid references auth.users(id) on delete set null;
alter table public.post_claims add column details_hidden_reason text check (details_hidden_reason is null or char_length(trim(details_hidden_reason)) between 5 and 1000);
grant select (hidden_at) on public.posts to authenticated;

-- A hidden post stays available to its owner and to people already in a request.
create function private.can_view_hidden_post(p_post_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.posts p where p.id = p_post_id and p.user_id = (select auth.uid()))
    or exists (
      select 1 from public.post_claims c
      where c.post_id = p_post_id and (select auth.uid()) in (c.poster_id, c.requester_id)
    );
$$;
revoke all on function private.can_view_hidden_post(uuid) from public, anon, authenticated;
grant execute on function private.can_view_hidden_post(uuid) to authenticated;

drop policy posts_read on public.posts;
create policy posts_read on public.posts for select to authenticated
  using (
    coalesce(private.is_verified_cvsu_user(), false)
    and not coalesce(private.is_account_suspended(), false)
    and (hidden_at is null or private.can_view_hidden_post(id))
  );

drop policy posts_create_own on public.posts;
create policy posts_create_own on public.posts for insert to authenticated
  with check (
    coalesce(private.is_verified_cvsu_user(), false)
    and not coalesce(private.is_account_limited(), false)
    and user_id = (select auth.uid())
  );
drop policy posts_update_own on public.posts;
create policy posts_update_own on public.posts for update to authenticated
  using (coalesce(private.is_verified_cvsu_user(), false) and not coalesce(private.is_account_suspended(), false) and user_id = (select auth.uid()))
  with check (coalesce(private.is_verified_cvsu_user(), false) and not coalesce(private.is_account_limited(), false) and user_id = (select auth.uid()));
drop policy posts_delete_own on public.posts;
create policy posts_delete_own on public.posts for delete to authenticated
  using (coalesce(private.is_verified_cvsu_user(), false) and not coalesce(private.is_account_suspended(), false) and user_id = (select auth.uid()));

drop policy profiles_read on public.profiles;
create policy profiles_read on public.profiles for select to authenticated
  using (coalesce(private.is_verified_cvsu_user(), false) and not coalesce(private.is_account_suspended(), false));
drop policy profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles for update to authenticated
  using (coalesce(private.is_verified_cvsu_user(), false) and not coalesce(private.is_account_suspended(), false) and id = (select auth.uid()))
  with check (coalesce(private.is_verified_cvsu_user(), false) and not coalesce(private.is_account_limited(), false) and id = (select auth.uid()));

drop policy claims_read_participants on public.post_claims;
create policy claims_read_participants on public.post_claims for select to authenticated
  using (
    coalesce(private.is_verified_cvsu_user(), false)
    and not coalesce(private.is_account_suspended(), false)
    and (poster_id = (select auth.uid()) or requester_id = (select auth.uid()))
  );

drop policy claim_messages_read_participants on public.claim_messages;
create policy claim_messages_read_participants on public.claim_messages for select to authenticated
  using (
    coalesce(private.is_verified_cvsu_user(), false)
    and not coalesce(private.is_account_suspended(), false)
    and hidden_at is null
    and exists (select 1 from public.post_claims c where c.id = claim_id and (select auth.uid()) in (c.poster_id, c.requester_id))
  );

drop policy notifications_read_own on public.notifications;
create policy notifications_read_own on public.notifications for select to authenticated
  using (coalesce(private.is_verified_cvsu_user(), false) and not coalesce(private.is_account_suspended(), false) and recipient_id = (select auth.uid()));
drop policy notifications_update_own on public.notifications;
create policy notifications_update_own on public.notifications for update to authenticated
  using (coalesce(private.is_verified_cvsu_user(), false) and not coalesce(private.is_account_suspended(), false) and recipient_id = (select auth.uid()))
  with check (coalesce(private.is_verified_cvsu_user(), false) and not coalesce(private.is_account_suspended(), false) and recipient_id = (select auth.uid()));

drop policy images_read on storage.objects;
create policy images_read on storage.objects for select to authenticated
  using (bucket_id in ('avatars', 'post-images') and coalesce(private.is_verified_cvsu_user(), false) and not coalesce(private.is_account_suspended(), false));
drop policy images_insert_own on storage.objects;
create policy images_insert_own on storage.objects for insert to authenticated
  with check (bucket_id in ('avatars', 'post-images') and coalesce(private.is_verified_cvsu_user(), false) and not coalesce(private.is_account_limited(), false)
    and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy images_update_own on storage.objects;
create policy images_update_own on storage.objects for update to authenticated
  using (bucket_id in ('avatars', 'post-images') and coalesce(private.is_verified_cvsu_user(), false) and not coalesce(private.is_account_suspended(), false)
    and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id in ('avatars', 'post-images') and coalesce(private.is_verified_cvsu_user(), false) and not coalesce(private.is_account_limited(), false)
    and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy images_delete_own on storage.objects;
create policy images_delete_own on storage.objects for delete to authenticated
  using (bucket_id in ('avatars', 'post-images') and coalesce(private.is_verified_cvsu_user(), false) and not coalesce(private.is_account_suspended(), false)
    and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy reports_create on public.post_reports;
create policy reports_create on public.post_reports for insert to authenticated
  with check (
    coalesce(private.is_verified_cvsu_user(), false)
    and not coalesce(private.is_account_limited(), false)
    and reporter_id = (select auth.uid())
    and exists (select 1 from public.posts p where p.id = post_id and p.user_id <> (select auth.uid()) and p.hidden_at is null)
  );

-- Reject new requests and messages from restricted accounts and hidden posts.
create or replace function public.create_post_claim_unguarded(p_post_id uuid, p_details text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare p public.posts%rowtype; result_id uuid;
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if private.is_account_limited() then raise exception 'Your account is restricted from creating requests.'; end if;
  if p_details is null or char_length(trim(p_details)) not between 10 and 1000 then raise exception 'Enter between 10 and 1000 characters.'; end if;
  select * into p from public.posts where id = p_post_id for update;
  if not found or p.status <> 'active' or p.hidden_at is not null then raise exception 'This post is no longer active.'; end if;
  if p.user_id = auth.uid() then raise exception 'You cannot respond to your own post.'; end if;
  if private.communication_blocked(p.user_id, auth.uid()) then raise exception 'Communication is unavailable for this user.'; end if;
  if exists (select 1 from public.post_claims where post_id = p.id and status = 'accepted') then raise exception 'A handover is already in progress.'; end if;
  insert into public.post_claims (post_id, poster_id, requester_id, details)
    values (p.id, p.user_id, auth.uid(), private.mask_chat_profanity(trim(p_details))) returning id into result_id;
  return result_id;
end; $$;
revoke all on function public.create_post_claim_unguarded(uuid, text) from public, anon, authenticated;

create or replace function public.send_claim_message(p_claim_id uuid, p_body text)
returns uuid language plpgsql security definer set search_path = '' as $$
begin
  if private.is_account_limited() then raise exception 'Your account is restricted from sending messages.'; end if;
  perform private.require_safe_claim(p_claim_id);
  return public.send_claim_message_unguarded(p_claim_id, p_body);
end; $$;

create or replace function public.request_claim_reopen(p_claim_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
begin
  if private.is_account_limited() then raise exception 'Your account is restricted from sending requests.'; end if;
  perform private.require_safe_claim(p_claim_id);
  return public.request_claim_reopen_unguarded(p_claim_id);
end; $$;

create or replace function public.report_claim_content(p_claim_id uuid, p_message_id uuid, p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c public.post_claims%rowtype; m public.claim_messages%rowtype; target_user uuid; selected_content text; kind text; result_id uuid;
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if private.is_account_limited() then raise exception 'Your account is restricted from submitting reports.'; end if;
  if p_reason is null or char_length(trim(p_reason)) not between 5 and 1000 then raise exception 'Enter a reason between 5 and 1000 characters.'; end if;
  select * into c from public.post_claims where id = p_claim_id;
  if not found or auth.uid() not in (c.poster_id, c.requester_id) then raise exception 'Request not found.'; end if;
  if p_message_id is null then
    target_user := c.requester_id; selected_content := c.details; kind := 'initial_response';
  else
    select * into m from public.claim_messages where id = p_message_id and claim_id = c.id;
    if not found then raise exception 'Message not found.'; end if;
    target_user := m.sender_id; selected_content := m.body; kind := 'message';
  end if;
  if target_user = auth.uid() then raise exception 'You cannot report your own content.'; end if;
  insert into public.chat_reports (claim_id, reporter_id, reported_user_id, message_id, content_kind, content_snapshot, reason)
    values (c.id, auth.uid(), target_user, p_message_id, kind, selected_content, trim(p_reason)) returning id into result_id;
  return result_id;
end; $$;

create or replace function public.request_handover_review(p_claim_id uuid, p_explanation text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c public.post_claims%rowtype; result uuid;
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if private.is_account_limited() then raise exception 'Your account is restricted from submitting review requests.'; end if;
  if p_explanation is null or char_length(trim(p_explanation)) not between 20 and 1000 then raise exception 'Explain your concern in 20 to 1000 characters.'; end if;
  select * into c from public.post_claims where id = p_claim_id;
  if not found or auth.uid() not in (c.poster_id, c.requester_id) then raise exception 'Request not found.'; end if;
  insert into private.handover_appeals(claim_id, requester_id, explanation) values(c.id, auth.uid(), trim(p_explanation)) returning id into result;
  return result;
end; $$;

-- Create exactly one case for each report or appeal.
create function private.create_case_for_post_report()
returns trigger language plpgsql security definer set search_path = '' as $$
declare owner_id uuid;
begin
  select p.user_id into owner_id from public.posts p where p.id = new.post_id;
  insert into private.moderation_cases (source_kind, post_report_id, post_id, reporter_id, reported_user_id)
  values ('post_report', new.id, new.post_id, new.reporter_id, owner_id)
  on conflict (post_report_id) do nothing;
  return new;
end; $$;
create trigger create_case_for_post_report after insert on public.post_reports
  for each row execute function private.create_case_for_post_report();

create function private.create_case_for_chat_report()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into private.moderation_cases (source_kind, chat_report_id, claim_id, reporter_id, reported_user_id)
  values ('chat_report', new.id, new.claim_id, new.reporter_id, new.reported_user_id)
  on conflict (chat_report_id) do nothing;
  return new;
end; $$;
create trigger create_case_for_chat_report after insert on public.chat_reports
  for each row execute function private.create_case_for_chat_report();

create function private.create_case_for_handover_appeal()
returns trigger language plpgsql security definer set search_path = '' as $$
declare c public.post_claims%rowtype; other_id uuid;
begin
  select * into c from public.post_claims where id = new.claim_id;
  other_id := case when c.poster_id = new.requester_id then c.requester_id else c.poster_id end;
  insert into private.moderation_cases (source_kind, handover_appeal_id, claim_id, reporter_id, reported_user_id)
  values ('handover_appeal', new.id, new.claim_id, new.requester_id, other_id)
  on conflict (handover_appeal_id) do nothing;
  return new;
end; $$;
create trigger create_case_for_handover_appeal after insert on private.handover_appeals
  for each row execute function private.create_case_for_handover_appeal();

-- Backfill cases for data created before this migration.
insert into private.moderation_cases (source_kind, post_report_id, post_id, reporter_id, reported_user_id, status)
select 'post_report', r.id, r.post_id, r.reporter_id, p.user_id, 'submitted'
from public.post_reports r join public.posts p on p.id = r.post_id
on conflict (post_report_id) do nothing;

insert into private.moderation_cases (source_kind, chat_report_id, claim_id, reporter_id, reported_user_id, status)
select 'chat_report', r.id, r.claim_id, r.reporter_id, r.reported_user_id, r.review_status
from public.chat_reports r
on conflict (chat_report_id) do nothing;

insert into private.moderation_cases (source_kind, handover_appeal_id, claim_id, reporter_id, reported_user_id, status)
select 'handover_appeal', a.id, a.claim_id, a.requester_id,
  case when c.poster_id = a.requester_id then c.requester_id else c.poster_id end, a.status
from private.handover_appeals a join public.post_claims c on c.id = a.claim_id
on conflict (handover_appeal_id) do nothing;

create function private.sync_moderation_case_status()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status is distinct from old.status then
    if new.chat_report_id is not null then
      update public.chat_reports set review_status = new.status where id = new.chat_report_id;
    end if;
    if new.handover_appeal_id is not null then
      update private.handover_appeals set status = new.status where id = new.handover_appeal_id;
    end if;
  end if;
  return new;
end; $$;
create trigger sync_moderation_case_status after update of status on private.moderation_cases
  for each row execute function private.sync_moderation_case_status();

-- Keep the queue in step if older administrative tooling edits a legacy row.
create function private.sync_case_from_chat_report()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.review_status is distinct from old.review_status then
    update private.moderation_cases c
    set status = new.review_status, version = c.version + 1
    where c.chat_report_id = new.id and c.status is distinct from new.review_status;
  end if;
  return new;
end; $$;
create trigger sync_case_from_chat_report after update of review_status on public.chat_reports
  for each row execute function private.sync_case_from_chat_report();

create function private.sync_case_from_handover_appeal()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status is distinct from old.status then
    update private.moderation_cases c
    set status = new.status, version = c.version + 1
    where c.handover_appeal_id = new.id and c.status is distinct from new.status;
  end if;
  return new;
end; $$;
create trigger sync_case_from_handover_appeal after update of status on private.handover_appeals
  for each row execute function private.sync_case_from_handover_appeal();

-- Copy legacy chat replies into the unified comment table; keep the legacy
-- table writable for older administrative tooling.
create function private.sync_legacy_chat_report_reply()
returns trigger language plpgsql security definer set search_path = '' as $$
declare target_case uuid;
begin
  select c.id into target_case from private.moderation_cases c where c.chat_report_id = new.report_id;
  if target_case is not null then
    insert into private.moderation_comments (case_id, author_id, body, visibility, created_at)
    values (target_case, new.author_id, new.message, 'reporter', new.created_at);
  end if;
  return new;
end; $$;
create trigger sync_legacy_chat_report_reply after insert on private.chat_report_replies
  for each row execute function private.sync_legacy_chat_report_reply();

insert into private.moderation_comments (case_id, author_id, body, visibility, created_at)
select c.id, r.author_id, r.message, 'reporter', r.created_at
from private.chat_report_replies r join private.moderation_cases c on c.chat_report_id = r.report_id;

create view private.v_moderation_queue as
select
  c.id, c.source_kind, c.status, c.priority, c.outcome, c.version,
  c.created_at, c.updated_at, c.resolved_at,
  c.post_id, c.claim_id, c.reporter_id, c.reported_user_id,
  coalesce(nullif(btrim(coalesce(rp.first_name, '') || ' ' || coalesce(rp.last_name, '')), ''), 'CVSU user') as reporter_name,
  case when up.id is null then null else coalesce(nullif(btrim(coalesce(up.first_name, '') || ' ' || coalesce(up.last_name, '')), ''), 'CVSU user') end as reported_name,
  coalesce(p.item, cp.item) as subject,
  coalesce(pr.reason, cr.reason, ha.explanation) as reason,
  cr.category as category,
  cr.content_kind as content_kind,
  coalesce(pr.created_at, cr.created_at, ha.created_at) as source_created_at,
  p.hidden_at as post_hidden_at
from private.moderation_cases c
left join public.post_reports pr on pr.id = c.post_report_id
left join public.chat_reports cr on cr.id = c.chat_report_id
left join private.handover_appeals ha on ha.id = c.handover_appeal_id
left join public.posts p on p.id = c.post_id
left join public.post_claims cl on cl.id = c.claim_id
left join public.posts cp on cp.id = cl.post_id
left join public.profiles rp on rp.id = c.reporter_id
left join public.profiles up on up.id = c.reported_user_id;

-- Notifications now support report replies and case creation.
alter table public.notifications add column case_id uuid references private.moderation_cases(id) on delete set null;
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'request_created', 'request_accepted', 'request_declined', 'request_cancelled',
  'handover_confirmed', 'handover_completed', 'message_received',
  'reopen_requested', 'reopen_accepted', 'reopen_declined',
  'report_reply', 'report_status_changed', 'moderation_case_created'
));
grant select (case_id) on public.notifications to authenticated;

create function private.notify_admin_new_case()
returns trigger language plpgsql security definer set search_path = '' as $$
declare admin_id uuid;
begin
  for admin_id in select a.user_id from private.admin_users a join public.profiles p on p.id = a.user_id where a.revoked_at is null loop
    insert into public.notifications (recipient_id, claim_id, case_id, kind)
    values (admin_id, new.claim_id, new.id, 'moderation_case_created');
  end loop;
  return new;
end; $$;
create trigger notify_admin_new_case after insert on private.moderation_cases
  for each row execute function private.notify_admin_new_case();

-- Administrator read APIs. No moderation table is queryable from the client.
create function public.admin_list_cases(
  p_status text default null,
  p_source text default null,
  p_priority text default null,
  p_offset integer default 0,
  p_limit integer default 30
)
returns table(
  id uuid, source_kind text, status text, priority text, outcome text,
  reporter_id uuid, reporter_name text, reported_user_id uuid, reported_name text,
  subject text, reason text, category text, content_kind text,
  created_at timestamptz, updated_at timestamptz, version integer
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  if p_offset is null or p_offset < 0 or p_offset > 100000 then raise exception 'Invalid offset.'; end if;
  if p_limit is null or p_limit < 1 or p_limit > 100 then raise exception 'Invalid limit.'; end if;
  if p_status is not null and p_status not in ('submitted', 'in_review', 'resolved') then raise exception 'Invalid status.'; end if;
  if p_source is not null and p_source not in ('post_report', 'chat_report', 'handover_appeal') then raise exception 'Invalid source.'; end if;
  if p_priority is not null and p_priority not in ('low', 'normal', 'high', 'urgent') then raise exception 'Invalid priority.'; end if;
  return query select q.id, q.source_kind, q.status, q.priority, q.outcome,
    q.reporter_id, q.reporter_name, q.reported_user_id, q.reported_name,
    q.subject, q.reason, q.category, q.content_kind, q.created_at, q.updated_at, q.version
  from private.v_moderation_queue q
  where (p_status is null or q.status = p_status)
    and (p_source is null or q.source_kind = p_source)
    and (p_priority is null or q.priority = p_priority)
  order by case q.priority when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end,
    q.created_at desc, q.id desc
  limit p_limit offset p_offset;
end; $$;
revoke all on function public.admin_list_cases(text, text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.admin_list_cases(text, text, text, integer, integer) to authenticated;

create function public.admin_get_case(p_case_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare payload jsonb;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  if p_case_id is null then raise exception 'Case not found.'; end if;
  select jsonb_build_object(
    'case', to_jsonb(c),
    'source', case c.source_kind
      when 'post_report' then jsonb_build_object(
        'kind', 'post_report', 'reason', pr.reason, 'created_at', pr.created_at,
        'post', case when p.id is null then null else jsonb_build_object(
          'id', p.id, 'user_id', p.user_id, 'type', p.type, 'item', p.item,
          'description', p.description, 'status', p.status, 'created_at', p.created_at, 'hidden_at', p.hidden_at
        ) end
      )
      when 'chat_report' then jsonb_build_object(
        'kind', 'chat_report', 'reason', cr.reason, 'category', cr.category,
        'content_kind', cr.content_kind, 'content_snapshot', cr.content_snapshot, 'created_at', cr.created_at,
        'content_hidden_at', case when cr.content_kind = 'message'
          then (select m.hidden_at from public.claim_messages m where m.id = cr.message_id)
          else cl.details_hidden_at end
      )
      else jsonb_build_object(
        'kind', 'handover_appeal', 'explanation', ha.explanation, 'created_at', ha.created_at
      )
    end,
    'reporter', case when rp.id is null then null else jsonb_build_object('id', rp.id, 'first_name', rp.first_name, 'last_name', rp.last_name) end,
    'reported_user', case when up.id is null then null else jsonb_build_object('id', up.id, 'first_name', up.first_name, 'last_name', up.last_name) end,
    'claim', case when cl.id is null then null else jsonb_build_object(
      'id', cl.id, 'status', cl.status, 'post_item', cp.item, 'post_type', cp.type,
      'poster_id', cl.poster_id, 'requester_id', cl.requester_id, 'created_at', cl.created_at
    ) end,
    'related', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', q.id, 'source_kind', q.source_kind, 'status', q.status,
        'reason', q.reason, 'created_at', q.created_at
      ) order by q.created_at desc, q.id desc)
      from private.v_moderation_queue q
      where q.id <> c.id
        and ((c.claim_id is not null and q.claim_id = c.claim_id) or (c.post_id is not null and q.post_id = c.post_id))
    ), '[]'::jsonb),
    'comments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'author_id', m.author_id,
        'author_name', coalesce(nullif(btrim(coalesce(ap.first_name, '') || ' ' || coalesce(ap.last_name, '')), ''), 'Administrator'),
        'body', m.body, 'visibility', m.visibility, 'created_at', m.created_at
      ) order by m.created_at, m.id)
      from private.moderation_comments m
      left join public.profiles ap on ap.id = m.author_id
      where m.case_id = c.id
    ), '[]'::jsonb),
    'audit', coalesce((
      select jsonb_agg(jsonb_build_object(
        'action', a.action,
        'actor_name', case when aa.id is null then 'System' else coalesce(nullif(btrim(coalesce(aa.first_name, '') || ' ' || coalesce(aa.last_name, '')), ''), 'Administrator') end,
        'detail', a.detail, 'created_at', a.created_at
      ) order by a.created_at, a.id)
      from private.admin_audit_log a
      left join public.profiles aa on aa.id = a.actor_id
      where a.case_id = c.id
    ), '[]'::jsonb),
    'restrictions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'kind', r.kind, 'reason', r.reason, 'starts_at', r.starts_at,
        'ends_at', r.ends_at, 'revoked_at', r.revoked_at, 'created_at', r.created_at
      ) order by r.created_at desc)
      from private.account_restrictions r
      where r.user_id = c.reported_user_id
    ), '[]'::jsonb)
  ) into payload
  from private.moderation_cases c
  left join public.post_reports pr on pr.id = c.post_report_id
  left join public.chat_reports cr on cr.id = c.chat_report_id
  left join private.handover_appeals ha on ha.id = c.handover_appeal_id
  left join public.posts p on p.id = c.post_id
  left join public.post_claims cl on cl.id = c.claim_id
  left join public.posts cp on cp.id = cl.post_id
  left join public.profiles rp on rp.id = c.reporter_id
  left join public.profiles up on up.id = c.reported_user_id
  where c.id = p_case_id;
  if payload is null then raise exception 'Case not found.'; end if;
  return payload;
end; $$;
revoke all on function public.admin_get_case(uuid) from public, anon, authenticated;
grant execute on function public.admin_get_case(uuid) to authenticated;

create function public.admin_get_case_audit(p_case_id uuid)
returns table(id bigint, action text, actor_id uuid, actor_name text, detail jsonb, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  if not exists (select 1 from private.moderation_cases where id = p_case_id) then raise exception 'Case not found.'; end if;
  return query select a.id, a.action, a.actor_id,
    case when p.id is null then 'System' else coalesce(nullif(btrim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')), ''), 'Administrator') end,
    a.detail, a.created_at
  from private.admin_audit_log a
  left join public.profiles p on p.id = a.actor_id
  where a.case_id = p_case_id
  order by a.created_at, a.id;
end; $$;
revoke all on function public.admin_get_case_audit(uuid) from public, anon, authenticated;
grant execute on function public.admin_get_case_audit(uuid) to authenticated;

create function public.admin_get_case_contact(p_case_id uuid)
returns table(post_contact text, post_messenger text, reporter_email text, reported_email text)
language plpgsql security definer set search_path = '' as $$
declare c private.moderation_cases%rowtype;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  select * into c from private.moderation_cases where id = p_case_id;
  if not found then raise exception 'Case not found.'; end if;
  insert into private.admin_audit_log (actor_id, action, entity_type, entity_id, case_id, detail)
  values ((select auth.uid()), 'case_contact_viewed', 'moderation_case', c.id, c.id, jsonb_build_object('reason', 'Administrator viewed contact details'));
  return query
  select coalesce(p.contact, cp.contact), coalesce(p.messenger, cp.messenger),
    (select u.email from auth.users u where u.id = c.reporter_id),
    (select u.email from auth.users u where u.id = c.reported_user_id)
  from private.moderation_cases mc
  left join public.posts p on p.id = mc.post_id
  left join public.post_claims cl on cl.id = mc.claim_id
  left join public.posts cp on cp.id = cl.post_id
  where mc.id = c.id;
end; $$;
revoke all on function public.admin_get_case_contact(uuid) from public, anon, authenticated;
grant execute on function public.admin_get_case_contact(uuid) to authenticated;

create function public.admin_list_user_restrictions(p_user_id uuid)
returns table(id uuid, kind text, reason text, starts_at timestamptz, ends_at timestamptz, revoked_at timestamptz, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  return query select r.id, r.kind, r.reason, r.starts_at, r.ends_at, r.revoked_at, r.created_at
  from private.account_restrictions r
  where r.user_id = p_user_id
  order by r.created_at desc, r.id desc
  limit 50;
end; $$;
revoke all on function public.admin_list_user_restrictions(uuid) from public, anon, authenticated;
grant execute on function public.admin_list_user_restrictions(uuid) to authenticated;

-- Administrator write APIs. Each call is validated, audited and versioned.
create function public.admin_update_case(
  p_case_id uuid,
  p_expected_version integer,
  p_status text default null,
  p_outcome text default null,
  p_priority text default null,
  p_reason text default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c private.moderation_cases%rowtype; new_status text; new_priority text; new_outcome text; reason_text text;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  select * into c from private.moderation_cases where id = p_case_id for update;
  if not found then raise exception 'Case not found.'; end if;
  if p_expected_version is null or p_expected_version <> c.version then raise exception 'CASE_CONFLICT'; end if;
  new_status := coalesce(p_status, c.status);
  new_priority := coalesce(p_priority, c.priority);
  if new_status not in ('submitted', 'in_review', 'resolved') then raise exception 'Invalid status.'; end if;
  if new_priority not in ('low', 'normal', 'high', 'urgent') then raise exception 'Invalid priority.'; end if;
  if p_outcome is not null and p_outcome not in ('no_action', 'information_provided', 'content_hidden', 'account_restricted', 'account_suspended', 'escalated', 'duplicate', 'other') then raise exception 'Invalid outcome.'; end if;
  new_outcome := case when new_status = 'resolved' then coalesce(p_outcome, c.outcome) else null end;
  if new_status = 'resolved' and new_outcome is null then raise exception 'Choose an outcome before resolving.'; end if;
  reason_text := nullif(btrim(coalesce(p_reason, '')), '');
  if p_reason is not null and reason_text is not null and char_length(reason_text) > 1000 then raise exception 'Keep the note under 1000 characters.'; end if;
  update private.moderation_cases
  set status = new_status,
      priority = new_priority,
      outcome = new_outcome,
      resolved_at = case when new_status = 'resolved' then coalesce(c.resolved_at, now()) else null end,
      resolved_by = case when new_status = 'resolved' then coalesce(c.resolved_by, (select auth.uid())) else null end,
      version = c.version + 1
  where id = c.id;
  insert into private.admin_audit_log (actor_id, action, entity_type, entity_id, case_id, detail)
  values ((select auth.uid()), 'case_updated', 'moderation_case', c.id, c.id, jsonb_build_object(
    'from_status', c.status, 'to_status', new_status,
    'from_priority', c.priority, 'to_priority', new_priority,
    'from_outcome', c.outcome, 'to_outcome', new_outcome,
    'reason', reason_text
  ));
  if new_status is distinct from c.status and c.reporter_id is not null then
    insert into public.notifications (recipient_id, claim_id, case_id, kind)
    values (c.reporter_id, c.claim_id, c.id, 'report_status_changed');
  end if;
  return public.admin_get_case(c.id);
end; $$;
revoke all on function public.admin_update_case(uuid, integer, text, text, text, text) from public, anon, authenticated;
grant execute on function public.admin_update_case(uuid, integer, text, text, text, text) to authenticated;

create function public.admin_add_note(p_case_id uuid, p_body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c private.moderation_cases%rowtype; note_id uuid;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  select * into c from private.moderation_cases where id = p_case_id;
  if not found then raise exception 'Case not found.'; end if;
  if p_body is null or char_length(trim(p_body)) not between 1 and 4000 then raise exception 'Enter a note between 1 and 4000 characters.'; end if;
  insert into private.moderation_comments (case_id, author_id, body, visibility)
  values (c.id, (select auth.uid()), trim(p_body), 'internal') returning id into note_id;
  insert into private.admin_audit_log (actor_id, action, entity_type, entity_id, case_id, detail)
  values ((select auth.uid()), 'note_added', 'moderation_case', c.id, c.id, jsonb_build_object('comment_id', note_id));
  return note_id;
end; $$;
revoke all on function public.admin_add_note(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_add_note(uuid, text) to authenticated;

create function public.admin_reply_reporter(p_case_id uuid, p_body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c private.moderation_cases%rowtype; reply_id uuid;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  select * into c from private.moderation_cases where id = p_case_id;
  if not found then raise exception 'Case not found.'; end if;
  if c.reporter_id is null then raise exception 'The reporter account is no longer available.'; end if;
  if p_body is null or char_length(trim(p_body)) not between 1 and 4000 then raise exception 'Enter a reply between 1 and 4000 characters.'; end if;
  insert into private.moderation_comments (case_id, author_id, body, visibility)
  values (c.id, (select auth.uid()), trim(p_body), 'reporter') returning id into reply_id;
  insert into private.admin_audit_log (actor_id, action, entity_type, entity_id, case_id, detail)
  values ((select auth.uid()), 'reporter_replied', 'moderation_case', c.id, c.id, jsonb_build_object('comment_id', reply_id));
  insert into public.notifications (recipient_id, claim_id, case_id, kind)
  values (c.reporter_id, c.claim_id, c.id, 'report_reply');
  return reply_id;
end; $$;
revoke all on function public.admin_reply_reporter(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_reply_reporter(uuid, text) to authenticated;

create function public.admin_hide_content(p_case_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare c private.moderation_cases%rowtype; cr public.chat_reports%rowtype; m public.claim_messages%rowtype; cl public.post_claims%rowtype; reason_text text; evidence_id uuid;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  select * into c from private.moderation_cases where id = p_case_id for update;
  if not found then raise exception 'Case not found.'; end if;
  reason_text := nullif(btrim(coalesce(p_reason, '')), '');
  if reason_text is null or char_length(reason_text) < 5 or char_length(reason_text) > 1000 then raise exception 'Enter a reason between 5 and 1000 characters.'; end if;
  if c.source_kind = 'post_report' then
    if c.post_id is null then raise exception 'The reported post is no longer available.'; end if;
    if exists (select 1 from public.posts where id = c.post_id and hidden_at is not null) then raise exception 'This content is already hidden.'; end if;
    insert into private.moderation_evidence (case_id, content_kind, content_id, snapshot)
    select c.id, 'post', p.id, jsonb_build_object('item', p.item, 'description', p.description, 'type', p.type, 'status', p.status)
    from public.posts p where p.id = c.post_id returning id into evidence_id;
    update public.posts set hidden_at = now(), hidden_by = (select auth.uid()), hidden_reason = reason_text where id = c.post_id;
  elsif c.source_kind = 'chat_report' then
    select * into cr from public.chat_reports where id = c.chat_report_id;
    if not found then raise exception 'The reported content is no longer available.'; end if;
    if cr.content_kind = 'message' and cr.message_id is not null then
      select * into m from public.claim_messages where id = cr.message_id for update;
      if not found then raise exception 'The reported message is no longer available.'; end if;
      if m.hidden_at is not null then raise exception 'This content is already hidden.'; end if;
      insert into private.moderation_evidence (case_id, content_kind, content_id, snapshot)
      values (c.id, 'claim_message', m.id, jsonb_build_object('body', m.body, 'sender_id', m.sender_id, 'claim_id', m.claim_id, 'created_at', m.created_at))
      returning id into evidence_id;
      update public.claim_messages set hidden_at = now(), hidden_by = (select auth.uid()), hidden_reason = reason_text where id = m.id;
    else
      select * into cl from public.post_claims where id = cr.claim_id for update;
      if not found then raise exception 'The reported response is no longer available.'; end if;
      if cl.details_hidden_at is not null then raise exception 'This content is already hidden.'; end if;
      insert into private.moderation_evidence (case_id, content_kind, content_id, snapshot)
      values (c.id, 'claim_details', cl.id, jsonb_build_object('details', cl.details, 'requester_id', cl.requester_id, 'created_at', cl.created_at))
      returning id into evidence_id;
      update public.post_claims
      set details = '[Content hidden by an administrator]',
          details_hidden_at = now(), details_hidden_by = (select auth.uid()), details_hidden_reason = reason_text
      where id = cl.id;
    end if;
  else
    raise exception 'This case has no reportable content to hide.';
  end if;
  insert into private.admin_audit_log (actor_id, action, entity_type, entity_id, case_id, detail)
  values ((select auth.uid()), 'content_hidden', 'moderation_case', c.id, c.id, jsonb_build_object('reason', reason_text, 'evidence_id', evidence_id));
end; $$;
revoke all on function public.admin_hide_content(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_hide_content(uuid, text) to authenticated;

create function public.admin_restore_content(p_case_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare c private.moderation_cases%rowtype; ev private.moderation_evidence%rowtype; reason_text text;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  select * into c from private.moderation_cases where id = p_case_id for update;
  if not found then raise exception 'Case not found.'; end if;
  reason_text := nullif(btrim(coalesce(p_reason, '')), '');
  if reason_text is null or char_length(reason_text) < 5 or char_length(reason_text) > 1000 then raise exception 'Enter a reason between 5 and 1000 characters.'; end if;
  select * into ev from private.moderation_evidence
  where case_id = c.id and restored_at is null
  order by created_at desc, id desc limit 1 for update;
  if not found then raise exception 'There is no hidden content to restore.'; end if;
  if ev.content_kind = 'post' then
    update public.posts set hidden_at = null, hidden_by = null, hidden_reason = null where id = ev.content_id;
  elsif ev.content_kind = 'claim_message' then
    update public.claim_messages set hidden_at = null, hidden_by = null, hidden_reason = null where id = ev.content_id;
  else
    update public.post_claims
    set details = coalesce(ev.snapshot->>'details', details),
        details_hidden_at = null, details_hidden_by = null, details_hidden_reason = null
    where id = ev.content_id;
  end if;
  update private.moderation_evidence set restored_at = now(), restored_by = (select auth.uid()) where id = ev.id;
  insert into private.admin_audit_log (actor_id, action, entity_type, entity_id, case_id, detail)
  values ((select auth.uid()), 'content_restored', 'moderation_case', c.id, c.id, jsonb_build_object('reason', reason_text, 'evidence_id', ev.id));
end; $$;
revoke all on function public.admin_restore_content(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_restore_content(uuid, text) to authenticated;

create function public.admin_restrict_account(p_user_id uuid, p_kind text, p_reason text, p_ends_at timestamptz default null)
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
  return restriction_id;
end; $$;
revoke all on function public.admin_restrict_account(uuid, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.admin_restrict_account(uuid, text, text, timestamptz) to authenticated;

create function public.admin_lift_restriction(p_restriction_id uuid, p_reason text)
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
end; $$;
revoke all on function public.admin_lift_restriction(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_lift_restriction(uuid, text) to authenticated;

-- Unified reporter history across post reports, chat reports and appeals.
create function public.list_my_reports(p_offset integer default 0)
returns table(id uuid, source_kind text, category text, reason text, status text, created_at timestamptz, reply text, replied_at timestamptz, claim_id uuid, post_id uuid, subject text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if private.is_account_suspended() then raise exception 'Your account is suspended.'; end if;
  if p_offset is null or p_offset < 0 or p_offset > 100000 then raise exception 'Invalid report offset.'; end if;
  return query
  select c.id, c.source_kind, nullif(cr.category, ''), coalesce(pr.reason, cr.reason, ha.explanation),
    c.status, c.created_at, response.body, response.created_at, c.claim_id, c.post_id,
    coalesce(p.item, cp.item)
  from private.moderation_cases c
  left join public.post_reports pr on pr.id = c.post_report_id
  left join public.chat_reports cr on cr.id = c.chat_report_id
  left join private.handover_appeals ha on ha.id = c.handover_appeal_id
  left join public.posts p on p.id = c.post_id
  left join public.post_claims cl on cl.id = c.claim_id
  left join public.posts cp on cp.id = cl.post_id
  left join lateral (
    select m.body, m.created_at from private.moderation_comments m
    where m.case_id = c.id and m.visibility = 'reporter'
    order by m.created_at desc, m.id desc limit 1
  ) response on true
  where c.reporter_id = (select auth.uid())
  order by c.created_at desc, c.id desc
  limit 30 offset p_offset;
end; $$;
revoke all on function public.list_my_reports(integer) from public, anon, authenticated;
grant execute on function public.list_my_reports(integer) to authenticated;

create or replace function public.list_my_chat_reports(p_offset integer default 0)
returns table(id uuid, content_kind text, category text, reason text, review_status text, created_at timestamptz, reply text, replied_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if private.is_account_suspended() then raise exception 'Your account is suspended.'; end if;
  if p_offset is null or p_offset < 0 or p_offset > 100000 then raise exception 'Invalid report offset.'; end if;
  return query select r.id, r.content_kind, r.category, r.reason, c.status, r.created_at, response.body, response.created_at
    from public.chat_reports r
    left join private.moderation_cases c on c.chat_report_id = r.id
    left join lateral (
      select m.body, m.created_at from private.moderation_comments m
      where m.case_id = c.id and m.visibility = 'reporter'
      order by m.created_at desc, m.id desc limit 1
    ) response on true
    where r.reporter_id = (select auth.uid())
    order by r.created_at desc, r.id desc limit 30 offset p_offset;
end; $$;

create or replace function public.list_my_handover_reviews()
returns table(id uuid, claim_id uuid, explanation text, status text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if private.is_account_suspended() then raise exception 'Your account is suspended.'; end if;
  return query select a.id, a.claim_id, a.explanation, a.status, a.created_at
  from private.handover_appeals a
  where a.requester_id = (select auth.uid())
  order by a.created_at desc, a.id desc limit 100;
end; $$;

revoke all on function private.create_case_for_post_report(), private.create_case_for_chat_report(), private.create_case_for_handover_appeal(),
  private.sync_moderation_case_status(), private.sync_legacy_chat_report_reply(), private.notify_admin_new_case()
  from public, anon, authenticated;
revoke all on function public.list_my_reports(integer), public.list_my_chat_reports(integer), public.list_my_handover_reviews()
  from public, anon, authenticated;
grant execute on function public.list_my_reports(integer), public.list_my_chat_reports(integer), public.list_my_handover_reviews()
  to authenticated;

commit;
-- END MIGRATION 20261216000000_admin_foundation.sql

-- BEGIN MIGRATION 20261217000000_default_admin_seed.sql
begin;

-- Development bootstrap administrator. This seed runs only on a brand-new
-- database: it skips when an administrator already exists or when any account
-- has already been created, so applying migrations to a live project never
-- introduces an account with known credentials.
--
-- The credentials below are intentionally simple for first setup and are
-- present in the repository. Change the password immediately after signing in.
-- Do not keep this account enabled with the default password in production.
--
-- To rebuild a fresh database without this account, run this first in the same
-- SQL Editor session:
--   set app.seed_default_admin = 'off';

create extension if not exists pgcrypto with schema extensions;

do $$
declare
  v_email text := 'admin@cvsu.edu.ph';
  v_password text := 'founditadmin123';
  v_user_id uuid;
begin
  if exists (select 1 from private.admin_users where revoked_at is null) then
    return;
  end if;

  if exists (select 1 from public.profiles) then
    return;
  end if;

  if coalesce(current_setting('app.seed_default_admin', true), 'on') = 'off' then
    return;
  end if;

  select id into v_user_id
  from auth.users
  where lower(email) = lower(v_email)
  order by created_at
  limit 1;

  if v_user_id is null then
    v_user_id := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      confirmation_token, email_change, email_change_token_new, recovery_token,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at
    ) values (
      '00000000-0000-0000-0000-000000000000', v_user_id, 'authenticated', 'authenticated',
      v_email, extensions.crypt(v_password, extensions.gen_salt('bf', 10)), now(),
      '', '', '', '',
      '{"provider":"email","providers":["email"]}'::jsonb,
      '{"first_name":"Admin","last_name":"Account"}'::jsonb,
      now(), now()
    );
  else
    update auth.users
    set email_confirmed_at = coalesce(email_confirmed_at, now()),
        encrypted_password = extensions.crypt(v_password, extensions.gen_salt('bf', 10)),
        updated_at = now()
    where id = v_user_id;
  end if;

  insert into public.profiles (id, first_name, last_name)
  values (v_user_id, 'Admin', 'Account')
  on conflict (id) do nothing;

  if not exists (
    select 1 from auth.identities
    where user_id = v_user_id and provider = 'email'
  ) then
    insert into auth.identities (
      id, user_id, provider, provider_id, identity_data,
      last_sign_in_at, created_at, updated_at
    ) values (
      gen_random_uuid(), v_user_id, 'email', v_user_id::text,
      jsonb_build_object(
        'sub', v_user_id::text,
        'email', v_email,
        'email_verified', true,
        'phone_verified', false
      ),
      now(), now(), now()
    );
  end if;

  insert into private.admin_users (user_id, granted_by)
  values (v_user_id, null)
  on conflict (user_id) do update
  set revoked_at = null, revoked_by = null, granted_at = now();
end $$;

commit;
-- END MIGRATION 20261217000000_default_admin_seed.sql

-- BEGIN MIGRATION 20261218000000_admin_dashboard.sql
begin;

-- Dashboard indexes. The existing feed indexes already cover post recency and
-- post type recency, so only global activity ranges need new indexes.
create index if not exists profiles_created_at_idx
  on public.profiles (created_at desc, id desc);
create index if not exists claims_created_at_idx
  on public.post_claims (created_at desc, id desc);
create index if not exists claims_status_created_at_idx
  on public.post_claims (status, created_at desc, id desc);
create index if not exists claims_status_updated_at_idx
  on public.post_claims (status, updated_at desc);
create index if not exists post_reports_created_at_idx
  on public.post_reports (created_at desc, id desc);
create index if not exists moderation_cases_created_at_idx
  on private.moderation_cases (created_at desc, id desc);
create index if not exists admin_audit_log_created_at_idx
  on private.admin_audit_log (created_at desc, id desc);

-- One administrator-only read for the overview screen. Metrics are computed
-- from the live tables instead of cached counters, so the dashboard cannot
-- disagree with the moderation queue or the feeds.
create function public.admin_dashboard_overview(p_days integer default 30)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_days integer;
  v_since timestamptz;
  v_total_users integer;
  v_new_users integer;
  v_total_posts integer;
  v_lost_posts integer;
  v_found_posts integer;
  v_returned_posts integer;
  v_active_posts integer;
  v_hidden_posts integer;
  v_lost_returned integer;
  v_found_returned integer;
  v_total_claims integer;
  v_pending_claims integer;
  v_accepted_claims integer;
  v_completed_claims integer;
  v_rejected_claims integer;
  v_cancelled_claims integer;
  v_total_cases integer;
  v_submitted_cases integer;
  v_in_review_cases integer;
  v_resolved_cases integer;
  v_trend jsonb;
  v_recent_reports jsonb;
  v_recent_activity jsonb;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  if p_days is null or p_days < 1 or p_days > 365 then raise exception 'Invalid date range.'; end if;
  v_days := p_days;
  v_since := (current_date - (v_days - 1))::timestamptz;

  select count(*) into v_total_users from public.profiles;
  select count(*) into v_new_users from public.profiles where created_at >= v_since;

  select
    count(*),
    count(*) filter (where type = 'lost'),
    count(*) filter (where type = 'found'),
    count(*) filter (where status = 'returned'),
    count(*) filter (where status = 'active'),
    count(*) filter (where hidden_at is not null),
    count(*) filter (where type = 'lost' and status = 'returned'),
    count(*) filter (where type = 'found' and status = 'returned')
  into v_total_posts, v_lost_posts, v_found_posts, v_returned_posts,
    v_active_posts, v_hidden_posts, v_lost_returned, v_found_returned
  from public.posts;

  select
    count(*),
    count(*) filter (where status = 'pending'),
    count(*) filter (where status = 'accepted'),
    count(*) filter (where status = 'completed'),
    count(*) filter (where status = 'rejected'),
    count(*) filter (where status = 'cancelled')
  into v_total_claims, v_pending_claims, v_accepted_claims,
    v_completed_claims, v_rejected_claims, v_cancelled_claims
  from public.post_claims;

  select
    count(*),
    count(*) filter (where status = 'submitted'),
    count(*) filter (where status = 'in_review'),
    count(*) filter (where status = 'resolved')
  into v_total_cases, v_submitted_cases, v_in_review_cases, v_resolved_cases
  from private.moderation_cases;

  with days as (
    select generate_series(v_since, current_date::timestamptz, interval '1 day') as day
  ),
  post_daily as (
    select date_trunc('day', created_at) as day,
      count(*) as posts,
      count(*) filter (where type = 'lost') as lost,
      count(*) filter (where type = 'found') as found
    from public.posts
    where created_at >= v_since
    group by 1
  ),
  claim_daily as (
    select date_trunc('day', created_at) as day, count(*) as claims
    from public.post_claims
    where created_at >= v_since
    group by 1
  ),
  report_daily as (
    select date_trunc('day', created_at) as day, count(*) as reports
    from private.moderation_cases
    where created_at >= v_since
    group by 1
  ),
  return_daily as (
    select date_trunc('day', updated_at) as day, count(*) as returns
    from public.post_claims
    where status = 'completed' and updated_at >= v_since
    group by 1
  ),
  user_daily as (
    select date_trunc('day', created_at) as day, count(*) as users
    from public.profiles
    where created_at >= v_since
    group by 1
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'date', to_char(d.day, 'YYYY-MM-DD'),
    'posts', coalesce(pd.posts, 0),
    'lost', coalesce(pd.lost, 0),
    'found', coalesce(pd.found, 0),
    'claims', coalesce(cd.claims, 0),
    'reports', coalesce(rd.reports, 0),
    'returns', coalesce(ret.returns, 0),
    'users', coalesce(ud.users, 0)
  ) order by d.day), '[]'::jsonb)
  into v_trend
  from days d
  left join post_daily pd on pd.day = d.day
  left join claim_daily cd on cd.day = d.day
  left join report_daily rd on rd.day = d.day
  left join return_daily ret on ret.day = d.day
  left join user_daily ud on ud.day = d.day;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', q.id,
    'source_kind', q.source_kind,
    'status', q.status,
    'priority', q.priority,
    'subject', q.subject,
    'reason', q.reason,
    'reporter_name', q.reporter_name,
    'created_at', q.created_at
  ) order by q.created_at desc, q.id desc), '[]'::jsonb)
  into v_recent_reports
  from (
    select * from private.v_moderation_queue
    order by created_at desc, id desc
    limit 5
  ) q;

  select coalesce(jsonb_agg(jsonb_build_object(
    'kind', a.kind,
    'action', a.action,
    'title', a.title,
    'detail', a.detail,
    'actor_name', a.actor_name,
    'created_at', a.created_at
  ) order by a.created_at desc, a.tiebreaker desc), '[]'::jsonb)
  into v_recent_activity
  from (
    select * from (
      select 'admin'::text as kind, l.action, l.entity_type as title,
        l.detail->>'reason' as detail,
        coalesce(nullif(btrim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')), ''), 'Administrator') as actor_name,
        l.created_at, l.id::text as tiebreaker
      from private.admin_audit_log l
      left join public.profiles p on p.id = l.actor_id
      union all
      select 'user', 'user_joined',
        coalesce(nullif(btrim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')), ''), 'CVSU user'),
        'Joined the app', null, p.created_at, p.id::text
      from public.profiles p
      union all
      select 'post', 'post_created', p.item,
        case p.type when 'lost' then 'Lost item report' else 'Found item report' end,
        coalesce(nullif(btrim(coalesce(pr.first_name, '') || ' ' || coalesce(pr.last_name, '')), ''), 'CVSU user'),
        p.created_at, p.id::text
      from public.posts p
      left join public.profiles pr on pr.id = p.user_id
      union all
      select 'claim', 'claim_created', cp.item,
        'New request', coalesce(nullif(btrim(coalesce(pr.first_name, '') || ' ' || coalesce(pr.last_name, '')), ''), 'CVSU user'),
        c.created_at, c.id::text
      from public.post_claims c
      join public.posts cp on cp.id = c.post_id
      left join public.profiles pr on pr.id = c.requester_id
    ) activity
    order by activity.created_at desc, activity.tiebreaker desc
    limit 8
  ) a;

  return jsonb_build_object(
    'generated_at', now(),
    'range_days', v_days,
    'range_start', v_since,
    'totals', jsonb_build_object(
      'users', v_total_users,
      'new_users', v_new_users,
      'posts', v_total_posts,
      'lost_posts', v_lost_posts,
      'found_posts', v_found_posts,
      'active_posts', v_active_posts,
      'returned_posts', v_returned_posts,
      'hidden_posts', v_hidden_posts,
      'claims', v_total_claims,
      'pending_claims', v_pending_claims,
      'accepted_claims', v_accepted_claims,
      'completed_claims', v_completed_claims,
      'rejected_claims', v_rejected_claims,
      'cancelled_claims', v_cancelled_claims,
      'approved_claims', v_accepted_claims + v_completed_claims,
      'reports', v_total_cases,
      'pending_reports', v_submitted_cases,
      'in_review_reports', v_in_review_cases,
      'resolved_reports', v_resolved_cases
    ),
    'recovery', jsonb_build_object(
      'overall', case when v_total_posts = 0 then 0 else round(v_returned_posts::numeric / v_total_posts, 4) end,
      'lost', case when v_lost_posts = 0 then 0 else round(v_lost_returned::numeric / v_lost_posts, 4) end,
      'found', case when v_found_posts = 0 then 0 else round(v_found_returned::numeric / v_found_posts, 4) end
    ),
    'by_type', jsonb_build_object(
      'lost', jsonb_build_object('total', v_lost_posts, 'active', v_lost_posts - v_lost_returned, 'returned', v_lost_returned),
      'found', jsonb_build_object('total', v_found_posts, 'active', v_found_posts - v_found_returned, 'returned', v_found_returned)
    ),
    'by_status', jsonb_build_object(
      'active', v_active_posts,
      'returned', v_returned_posts,
      'hidden', v_hidden_posts
    ),
    'claims_by_status', jsonb_build_object(
      'pending', v_pending_claims,
      'accepted', v_accepted_claims,
      'completed', v_completed_claims,
      'rejected', v_rejected_claims,
      'cancelled', v_cancelled_claims
    ),
    'reports_by_status', jsonb_build_object(
      'submitted', v_submitted_cases,
      'in_review', v_in_review_cases,
      'resolved', v_resolved_cases
    ),
    'trend', v_trend,
    'recent_reports', v_recent_reports,
    'recent_activity', v_recent_activity
  );
end; $$;
revoke all on function public.admin_dashboard_overview(integer) from public, anon, authenticated;
grant execute on function public.admin_dashboard_overview(integer) to authenticated;

commit;
-- END MIGRATION 20261218000000_admin_dashboard.sql
-- BEGIN MIGRATION 20261219000000_content_moderation_notifications.sql
begin;

-- Inform the owner when an administrator hides or restores their content.
-- The notification is deliberately generic: the internal moderation reason
-- stays in the administrator audit log instead of being shown to the owner.
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'request_created', 'request_accepted', 'request_declined', 'request_cancelled',
  'handover_confirmed', 'handover_completed', 'message_received',
  'reopen_requested', 'reopen_accepted', 'reopen_declined',
  'report_reply', 'report_status_changed', 'moderation_case_created',
  'content_hidden', 'content_restored'
));

create function private.notify_post_moderation_event()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.hidden_at is not null and old.hidden_at is null then
    insert into public.notifications (recipient_id, kind) values (new.user_id, 'content_hidden');
  elsif new.hidden_at is null and old.hidden_at is not null then
    insert into public.notifications (recipient_id, kind) values (new.user_id, 'content_restored');
  end if;
  return new;
end; $$;
revoke all on function private.notify_post_moderation_event() from public, anon, authenticated;
create trigger notify_post_moderation_event after update of hidden_at on public.posts
  for each row execute function private.notify_post_moderation_event();

create function private.notify_claim_message_moderation_event()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.hidden_at is not null and old.hidden_at is null then
    insert into public.notifications (recipient_id, claim_id, kind) values (new.sender_id, new.claim_id, 'content_hidden');
  elsif new.hidden_at is null and old.hidden_at is not null then
    insert into public.notifications (recipient_id, claim_id, kind) values (new.sender_id, new.claim_id, 'content_restored');
  end if;
  return new;
end; $$;
revoke all on function private.notify_claim_message_moderation_event() from public, anon, authenticated;
create trigger notify_claim_message_moderation_event after update of hidden_at on public.claim_messages
  for each row execute function private.notify_claim_message_moderation_event();

create function private.notify_claim_details_moderation_event()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.details_hidden_at is not null and old.details_hidden_at is null then
    insert into public.notifications (recipient_id, claim_id, kind) values (new.requester_id, new.id, 'content_hidden');
  elsif new.details_hidden_at is null and old.details_hidden_at is not null then
    insert into public.notifications (recipient_id, claim_id, kind) values (new.requester_id, new.id, 'content_restored');
  end if;
  return new;
end; $$;
revoke all on function private.notify_claim_details_moderation_event() from public, anon, authenticated;
create trigger notify_claim_details_moderation_event after update of details_hidden_at on public.post_claims
  for each row execute function private.notify_claim_details_moderation_event();

commit;
-- END MIGRATION 20261219000000_content_moderation_notifications.sql
-- BEGIN MIGRATION 20261220000000_admin_users.sql
begin;

-- Administrator account directory. Accounts are searchable and readable only
-- through these security-definer RPCs; private administrator tables and
-- auth.users stay closed to the client.
create function public.admin_search_users(
  p_query text default null,
  p_filter text default null,
  p_offset integer default 0,
  p_limit integer default 25
)
returns table(
  id uuid, first_name text, last_name text, email text, created_at timestamptz,
  is_admin boolean, restriction_level text, verified boolean, total_count integer
)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_query text := nullif(btrim(coalesce(p_query, '')), '');
  v_filter text := coalesce(nullif(btrim(coalesce(p_filter, '')), ''), 'all');
  v_pattern text;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  if p_offset is null or p_offset < 0 or p_offset > 100000 then raise exception 'Invalid offset.'; end if;
  if p_limit is null or p_limit < 1 or p_limit > 100 then raise exception 'Invalid limit.'; end if;
  if v_filter not in ('all', 'admins', 'restricted', 'suspended', 'unverified') then raise exception 'Invalid filter.'; end if;
  if v_query is not null and char_length(v_query) > 100 then raise exception 'Search is too long.'; end if;
  v_pattern := '%' || coalesce(v_query, '') || '%';
  return query
  select p.id, p.first_name, p.last_name, u.email::text, p.created_at,
    exists (select 1 from private.admin_users a where a.user_id = p.id and a.revoked_at is null),
    private.account_restriction_level(p.id),
    coalesce(u.email_confirmed_at is not null
      and lower(split_part(u.email, '@', 2)) = 'cvsu.edu.ph'
      and split_part(u.email, '@', 3) = '', false),
    count(*) over()::integer
  from public.profiles p
  join auth.users u on u.id = p.id
  where (v_query is null
      or p.first_name ilike v_pattern
      or p.last_name ilike v_pattern
      or (p.first_name || ' ' || p.last_name) ilike v_pattern
      or (p.last_name || ' ' || p.first_name) ilike v_pattern
      or u.email ilike v_pattern)
    and (
      v_filter = 'all'
      or (v_filter = 'admins' and exists (select 1 from private.admin_users a where a.user_id = p.id and a.revoked_at is null))
      or (v_filter = 'restricted' and private.account_restriction_level(p.id) <> 'none')
      or (v_filter = 'suspended' and private.account_restriction_level(p.id) = 'suspended')
      or (v_filter = 'unverified' and not coalesce(u.email_confirmed_at is not null
        and lower(split_part(u.email, '@', 2)) = 'cvsu.edu.ph'
        and split_part(u.email, '@', 3) = '', false))
    )
  order by p.created_at desc, p.id desc
  limit p_limit offset p_offset;
end; $$;
revoke all on function public.admin_search_users(text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.admin_search_users(text, text, integer, integer) to authenticated;

create function public.admin_get_user(p_user_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare payload jsonb;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  if p_user_id is null or not exists (select 1 from public.profiles where id = p_user_id) then raise exception 'Account not found.'; end if;
  select jsonb_build_object(
    'profile', jsonb_build_object(
      'id', p.id, 'first_name', p.first_name, 'last_name', p.last_name,
      'avatar_path', p.avatar_path, 'created_at', p.created_at, 'updated_at', p.updated_at
    ),
    'account', jsonb_build_object(
      'email', u.email, 'email_confirmed_at', u.email_confirmed_at, 'created_at', u.created_at
    ),
    'verified', coalesce(u.email_confirmed_at is not null
      and lower(split_part(u.email, '@', 2)) = 'cvsu.edu.ph'
      and split_part(u.email, '@', 3) = '', false),
    'admin', jsonb_build_object(
      'active', coalesce((select a.revoked_at is null from private.admin_users a where a.user_id = p.id), false),
      'granted_at', (select a.granted_at from private.admin_users a where a.user_id = p.id),
      'granted_by', (select a.granted_by from private.admin_users a where a.user_id = p.id),
      'granted_by_name', (select coalesce(nullif(btrim(coalesce(gp.first_name, '') || ' ' || coalesce(gp.last_name, '')), ''), 'Administrator') from private.admin_users a left join public.profiles gp on gp.id = a.granted_by where a.user_id = p.id),
      'revoked_at', (select a.revoked_at from private.admin_users a where a.user_id = p.id),
      'revoked_by', (select a.revoked_by from private.admin_users a where a.user_id = p.id)
    ),
    'restriction_level', private.account_restriction_level(p.id),
    'counts', jsonb_build_object(
      'posts', (select count(*)::integer from public.posts where user_id = p.id),
      'hidden_posts', (select count(*)::integer from public.posts where user_id = p.id and hidden_at is not null),
      'requests_sent', (select count(*)::integer from public.post_claims where requester_id = p.id),
      'requests_received', (select count(*)::integer from public.post_claims where poster_id = p.id),
      'reports_submitted', (select count(*)::integer from private.moderation_cases where reporter_id = p.id),
      'reports_received', (select count(*)::integer from private.moderation_cases where reported_user_id = p.id),
      'sessions', (select count(*)::integer from auth.sessions s where s.user_id = p.id and (s.not_after is null or s.not_after > now()))
    ),
    'restrictions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'kind', r.kind, 'reason', r.reason, 'starts_at', r.starts_at,
        'ends_at', r.ends_at, 'revoked_at', r.revoked_at, 'created_at', r.created_at
      ) order by r.created_at desc, r.id desc)
      from (select * from private.account_restrictions where user_id = p.id order by created_at desc, id desc limit 50) r
    ), '[]'::jsonb),
    'recent_posts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', rp.id, 'type', rp.type, 'item', rp.item, 'status', rp.status,
        'hidden_at', rp.hidden_at, 'created_at', rp.created_at
      ) order by rp.created_at desc, rp.id desc)
      from (select * from public.posts where user_id = p.id order by created_at desc, id desc limit 5) rp
    ), '[]'::jsonb),
    'recent_reports', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', q.id, 'source_kind', q.source_kind, 'status', q.status, 'priority', q.priority,
        'subject', q.subject, 'reason', q.reason, 'created_at', q.created_at,
        'role', case when q.reported_user_id = p.id then 'reported' else 'reporter' end
      ) order by q.created_at desc, q.id desc)
      from (select * from private.v_moderation_queue where reporter_id = p.id or reported_user_id = p.id order by created_at desc, id desc limit 5) q
    ), '[]'::jsonb),
    'sessions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'user_agent', s.user_agent, 'created_at', s.created_at,
        'updated_at', s.updated_at, 'not_after', s.not_after
      ) order by s.updated_at desc nulls last, s.created_at desc)
      from (select * from auth.sessions where user_id = p.id and (not_after is null or not_after > now()) order by updated_at desc nulls last, created_at desc limit 5) s
    ), '[]'::jsonb),
    'audit', coalesce((
      select jsonb_agg(jsonb_build_object(
        'action', a.action,
        'actor_name', coalesce(nullif(btrim(coalesce(ap.first_name, '') || ' ' || coalesce(ap.last_name, '')), ''), 'Administrator'),
        'detail', a.detail, 'case_id', a.case_id, 'created_at', a.created_at
      ) order by a.created_at desc, a.id desc)
      from (
        select * from private.admin_audit_log a
        where (a.entity_type = 'profile' and a.entity_id = p.id)
          or (a.case_id in (select c.id from private.moderation_cases c where c.reporter_id = p.id or c.reported_user_id = p.id))
        order by a.created_at desc, a.id desc limit 30
      ) a
      left join public.profiles ap on ap.id = a.actor_id
    ), '[]'::jsonb)
  ) into payload
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.id = p_user_id;
  return payload;
end; $$;
revoke all on function public.admin_get_user(uuid) from public, anon, authenticated;
grant execute on function public.admin_get_user(uuid) to authenticated;

create function public.admin_grant_role(p_user_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_email text;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  select u.email into v_email
  from auth.users u join public.profiles p on p.id = u.id
  where u.id = p_user_id;
  if not found then raise exception 'Account not found.'; end if;
  if not exists (
    select 1 from auth.users u
    where u.id = p_user_id
      and u.email_confirmed_at is not null
      and lower(split_part(u.email, '@', 2)) = 'cvsu.edu.ph'
      and split_part(u.email, '@', 3) = ''
  ) then raise exception 'Only a confirmed @cvsu.edu.ph account can be an administrator.'; end if;
  if private.account_restriction_level(p_user_id) = 'suspended' then raise exception 'A suspended account cannot be an administrator.'; end if;
  if exists (select 1 from private.admin_users where user_id = p_user_id and revoked_at is null) then raise exception 'This account is already an administrator.'; end if;
  insert into private.admin_users (user_id, granted_by, granted_at, revoked_at, revoked_by)
  values (p_user_id, (select auth.uid()), now(), null, null)
  on conflict (user_id) do update
    set granted_by = excluded.granted_by, granted_at = excluded.granted_at, revoked_at = null, revoked_by = null;
  insert into private.admin_audit_log (actor_id, action, entity_type, entity_id, detail)
  values ((select auth.uid()), 'admin_granted', 'profile', p_user_id, jsonb_build_object('email', v_email));
end; $$;
revoke all on function public.admin_grant_role(uuid) from public, anon, authenticated;
grant execute on function public.admin_grant_role(uuid) to authenticated;

create function public.admin_revoke_role(p_user_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_email text;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  if p_user_id is null or p_user_id = (select auth.uid()) then raise exception 'You cannot revoke your own administrator access.'; end if;
  lock table private.admin_users in share row exclusive mode;
  select u.email into v_email
  from auth.users u join public.profiles p on p.id = u.id
  where u.id = p_user_id;
  if not found then raise exception 'Account not found.'; end if;
  if not exists (select 1 from private.admin_users where user_id = p_user_id and revoked_at is null) then raise exception 'This account is not an administrator.'; end if;
  if (select count(*) from private.admin_users where revoked_at is null) <= 1 then raise exception 'At least one administrator must remain.'; end if;
  update private.admin_users set revoked_at = now(), revoked_by = (select auth.uid()) where user_id = p_user_id;
  insert into private.admin_audit_log (actor_id, action, entity_type, entity_id, detail)
  values ((select auth.uid()), 'admin_revoked', 'profile', p_user_id, jsonb_build_object('email', v_email));
end; $$;
revoke all on function public.admin_revoke_role(uuid) from public, anon, authenticated;
grant execute on function public.admin_revoke_role(uuid) to authenticated;

commit;
-- END MIGRATION 20261220000000_admin_users.sql
-- BEGIN MIGRATION 20261221000000_admin_items.sql
begin;

-- Administrator item and request directory. Posts, requests and their
-- participants are browsable only through these security-definer RPCs.
-- Initial responses are visible for moderation; claim message bodies stay
-- private. Hiding reuses the existing evidence, audit and notification paths.

create index posts_hidden_feed_idx on public.posts (created_at desc, id desc)
  where hidden_at is not null;

create function public.admin_list_items(
  p_query text default null,
  p_type text default null,
  p_status text default null,
  p_hidden boolean default null,
  p_reported boolean default null,
  p_from timestamptz default null,
  p_offset integer default 0,
  p_limit integer default 25
)
returns table(
  id uuid, user_id uuid, owner_name text, type text, item text, status text,
  hidden_at timestamptz, created_at timestamptz, report_count integer,
  claim_count integer, total_count integer
)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_query text := nullif(btrim(coalesce(p_query, '')), '');
  v_pattern text;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  if p_offset is null or p_offset < 0 or p_offset > 100000 then raise exception 'Invalid offset.'; end if;
  if p_limit is null or p_limit < 1 or p_limit > 100 then raise exception 'Invalid limit.'; end if;
  if p_type is not null and p_type not in ('lost', 'found') then raise exception 'Invalid type.'; end if;
  if p_status is not null and p_status not in ('active', 'returned') then raise exception 'Invalid status.'; end if;
  if v_query is not null and char_length(v_query) > 100 then raise exception 'Search is too long.'; end if;
  v_pattern := '%' || coalesce(v_query, '') || '%';
  return query
  select p.id, p.user_id,
    coalesce(nullif(btrim(coalesce(pr.first_name, '') || ' ' || coalesce(pr.last_name, '')), ''), 'CVSU user'),
    p.type, p.item, p.status, p.hidden_at, p.created_at,
    (select count(distinct c.id)::integer from private.moderation_cases c
      where c.post_id = p.id
        or c.claim_id in (select cl.id from public.post_claims cl where cl.post_id = p.id)),
    (select count(*)::integer from public.post_claims cl where cl.post_id = p.id),
    count(*) over()::integer
  from public.posts p
  join public.profiles pr on pr.id = p.user_id
  left join auth.users u on u.id = p.user_id
  where (v_query is null
      or p.item ilike v_pattern
      or p.description ilike v_pattern
      or pr.first_name ilike v_pattern
      or pr.last_name ilike v_pattern
      or (pr.first_name || ' ' || pr.last_name) ilike v_pattern
      or (pr.last_name || ' ' || pr.first_name) ilike v_pattern
      or u.email ilike v_pattern)
    and (p_type is null or p.type = p_type)
    and (p_status is null or p.status = p_status)
    and (p_hidden is null or (p.hidden_at is not null) = p_hidden)
    and (p_reported is null or (
      exists (
        select 1 from private.moderation_cases c
        where c.post_id = p.id
          or c.claim_id in (select cl.id from public.post_claims cl where cl.post_id = p.id)
      )
    ) = p_reported)
    and (p_from is null or p.created_at >= p_from)
  order by p.created_at desc, p.id desc
  limit p_limit offset p_offset;
end; $$;
revoke all on function public.admin_list_items(text, text, text, boolean, boolean, timestamptz, integer, integer) from public, anon, authenticated;
grant execute on function public.admin_list_items(text, text, text, boolean, boolean, timestamptz, integer, integer) to authenticated;

create function public.admin_get_item(p_post_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare payload jsonb;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  if p_post_id is null then raise exception 'Item not found.'; end if;
  select jsonb_build_object(
    'post', jsonb_build_object(
      'id', p.id, 'user_id', p.user_id, 'type', p.type, 'item', p.item,
      'description', p.description, 'location', p.location, 'status', p.status,
      'image_paths', to_jsonb(coalesce(p.image_paths, '{}'::text[])),
      'latitude', p.latitude, 'longitude', p.longitude,
      'hidden_at', p.hidden_at, 'hidden_reason', p.hidden_reason,
      'created_at', p.created_at, 'updated_at', p.updated_at
    ),
    'owner', jsonb_build_object(
      'id', pr.id, 'first_name', pr.first_name, 'last_name', pr.last_name,
      'avatar_path', pr.avatar_path,
      'restriction_level', private.account_restriction_level(pr.id),
      'verified', coalesce(u.email_confirmed_at is not null
        and lower(split_part(u.email, '@', 2)) = 'cvsu.edu.ph'
        and split_part(u.email, '@', 3) = '', false)
    ),
    'counts', jsonb_build_object(
      'requests', (select count(*)::integer from public.post_claims cl where cl.post_id = p.id),
      'reports', (select count(distinct c.id)::integer from private.moderation_cases c
        where c.post_id = p.id
          or c.claim_id in (select cl.id from public.post_claims cl where cl.post_id = p.id)),
      'messages', (select count(*)::integer from public.claim_messages m
        join public.post_claims cl on cl.id = m.claim_id where cl.post_id = p.id)
    ),
    'requests', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', rcl.id, 'status', rcl.status,
        'requester_id', rcl.requester_id,
        'requester_name', coalesce(nullif(btrim(coalesce(rp.first_name, '') || ' ' || coalesce(rp.last_name, '')), ''), 'CVSU user'),
        'details_hidden_at', rcl.details_hidden_at,
        'created_at', rcl.created_at, 'updated_at', rcl.updated_at,
        'message_count', (select count(*)::integer from public.claim_messages m where m.claim_id = rcl.id),
        'report_count', (select count(*)::integer from private.moderation_cases rc where rc.claim_id = rcl.id)
      ) order by rcl.created_at desc, rcl.id desc)
      from (select * from public.post_claims where post_id = p.id order by created_at desc, id desc limit 50) rcl
      left join public.profiles rp on rp.id = rcl.requester_id
    ), '[]'::jsonb),
    'cases', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', q.id, 'source_kind', q.source_kind, 'status', q.status, 'priority', q.priority,
        'reason', q.reason, 'reporter_name', q.reporter_name, 'created_at', q.created_at
      ) order by q.created_at desc, q.id desc)
      from private.v_moderation_queue q
      where q.post_id = p.id
        or q.claim_id in (select cl.id from public.post_claims cl where cl.post_id = p.id)
    ), '[]'::jsonb),
    'audit', coalesce((
      select jsonb_agg(jsonb_build_object(
        'action', a.action,
        'actor_name', coalesce(nullif(btrim(coalesce(aa.first_name, '') || ' ' || coalesce(aa.last_name, '')), ''), 'Administrator'),
        'detail', a.detail, 'case_id', a.case_id, 'created_at', a.created_at
      ) order by a.created_at desc, a.id desc)
      from (
        select * from private.admin_audit_log lg
        where (lg.entity_type = 'post' and lg.entity_id = p.id)
          or lg.case_id in (
            select mc.id from private.moderation_cases mc
            where mc.post_id = p.id
              or mc.claim_id in (select cl.id from public.post_claims cl where cl.post_id = p.id)
          )
        order by lg.created_at desc, lg.id desc limit 30
      ) a
      left join public.profiles aa on aa.id = a.actor_id
    ), '[]'::jsonb)
  ) into payload
  from public.posts p
  join public.profiles pr on pr.id = p.user_id
  left join auth.users u on u.id = p.user_id
  where p.id = p_post_id;
  if payload is null then raise exception 'Item not found.'; end if;
  return payload;
end; $$;
revoke all on function public.admin_get_item(uuid) from public, anon, authenticated;
grant execute on function public.admin_get_item(uuid) to authenticated;

create function public.admin_get_item_contact(p_post_id uuid)
returns table(post_contact text, post_messenger text, owner_email text)
language plpgsql security definer set search_path = '' as $$
declare p public.posts%rowtype;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  select * into p from public.posts where id = p_post_id;
  if not found then raise exception 'Item not found.'; end if;
  insert into private.admin_audit_log (actor_id, action, entity_type, entity_id, detail)
  values ((select auth.uid()), 'item_contact_viewed', 'post', p.id, jsonb_build_object('reason', 'Administrator viewed item contact details'));
  return query
  select p.contact, p.messenger, (select u.email from auth.users u where u.id = p.user_id);
end; $$;
revoke all on function public.admin_get_item_contact(uuid) from public, anon, authenticated;
grant execute on function public.admin_get_item_contact(uuid) to authenticated;

create function public.admin_hide_item(p_post_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare p public.posts%rowtype; reason_text text; evidence_id uuid;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  select * into p from public.posts where id = p_post_id for update;
  if not found then raise exception 'Item not found.'; end if;
  reason_text := nullif(btrim(coalesce(p_reason, '')), '');
  if reason_text is null or char_length(reason_text) < 5 or char_length(reason_text) > 1000 then raise exception 'Enter a reason between 5 and 1000 characters.'; end if;
  if p.hidden_at is not null then raise exception 'This item is already hidden.'; end if;
  insert into private.moderation_evidence (case_id, content_kind, content_id, snapshot)
  values (null, 'post', p.id, jsonb_build_object(
    'item', p.item, 'description', p.description, 'type', p.type, 'status', p.status,
    'image_paths', p.image_paths, 'location', p.location
  )) returning id into evidence_id;
  update public.posts
  set hidden_at = now(), hidden_by = (select auth.uid()), hidden_reason = reason_text
  where id = p.id;
  insert into private.admin_audit_log (actor_id, action, entity_type, entity_id, detail)
  values ((select auth.uid()), 'content_hidden', 'post', p.id, jsonb_build_object('reason', reason_text, 'evidence_id', evidence_id));
end; $$;
revoke all on function public.admin_hide_item(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_hide_item(uuid, text) to authenticated;

create function public.admin_restore_item(p_post_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare p public.posts%rowtype; ev private.moderation_evidence%rowtype; reason_text text;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  select * into p from public.posts where id = p_post_id for update;
  if not found then raise exception 'Item not found.'; end if;
  reason_text := nullif(btrim(coalesce(p_reason, '')), '');
  if reason_text is null or char_length(reason_text) < 5 or char_length(reason_text) > 1000 then raise exception 'Enter a reason between 5 and 1000 characters.'; end if;
  if p.hidden_at is null then raise exception 'This item is not hidden.'; end if;
  select * into ev from private.moderation_evidence
  where content_kind = 'post' and content_id = p.id and restored_at is null
  order by created_at desc, id desc limit 1 for update;
  if not found then raise exception 'There is no hidden content to restore.'; end if;
  update public.posts set hidden_at = null, hidden_by = null, hidden_reason = null where id = p.id;
  update private.moderation_evidence set restored_at = now(), restored_by = (select auth.uid()) where id = ev.id;
  insert into private.admin_audit_log (actor_id, action, entity_type, entity_id, case_id, detail)
  values ((select auth.uid()), 'content_restored', 'post', p.id, ev.case_id, jsonb_build_object('reason', reason_text, 'evidence_id', ev.id));
end; $$;
revoke all on function public.admin_restore_item(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_restore_item(uuid, text) to authenticated;

create function public.admin_list_claims(
  p_query text default null,
  p_status text default null,
  p_hidden boolean default null,
  p_reported boolean default null,
  p_from timestamptz default null,
  p_offset integer default 0,
  p_limit integer default 25
)
returns table(
  id uuid, post_id uuid, post_item text, post_type text, status text,
  poster_id uuid, poster_name text, requester_id uuid, requester_name text,
  details_hidden_at timestamptz, created_at timestamptz, updated_at timestamptz,
  report_count integer, message_count integer, total_count integer
)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_query text := nullif(btrim(coalesce(p_query, '')), '');
  v_pattern text;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  if p_offset is null or p_offset < 0 or p_offset > 100000 then raise exception 'Invalid offset.'; end if;
  if p_limit is null or p_limit < 1 or p_limit > 100 then raise exception 'Invalid limit.'; end if;
  if p_status is not null and p_status not in ('pending', 'accepted', 'completed', 'rejected', 'cancelled') then raise exception 'Invalid status.'; end if;
  if v_query is not null and char_length(v_query) > 100 then raise exception 'Search is too long.'; end if;
  v_pattern := '%' || coalesce(v_query, '') || '%';
  return query
  select c.id, c.post_id, p.item, p.type, c.status,
    c.poster_id,
    coalesce(nullif(btrim(coalesce(pp.first_name, '') || ' ' || coalesce(pp.last_name, '')), ''), 'CVSU user'),
    c.requester_id,
    coalesce(nullif(btrim(coalesce(rp.first_name, '') || ' ' || coalesce(rp.last_name, '')), ''), 'CVSU user'),
    c.details_hidden_at, c.created_at, c.updated_at,
    (select count(*)::integer from private.moderation_cases mc where mc.claim_id = c.id),
    (select count(*)::integer from public.claim_messages m where m.claim_id = c.id),
    count(*) over()::integer
  from public.post_claims c
  join public.posts p on p.id = c.post_id
  join public.profiles pp on pp.id = c.poster_id
  join public.profiles rp on rp.id = c.requester_id
  left join auth.users pu on pu.id = c.poster_id
  left join auth.users ru on ru.id = c.requester_id
  where (v_query is null
      or p.item ilike v_pattern
      or p.description ilike v_pattern
      or pp.first_name ilike v_pattern
      or pp.last_name ilike v_pattern
      or (pp.first_name || ' ' || pp.last_name) ilike v_pattern
      or rp.first_name ilike v_pattern
      or rp.last_name ilike v_pattern
      or (rp.first_name || ' ' || rp.last_name) ilike v_pattern
      or pu.email ilike v_pattern
      or ru.email ilike v_pattern)
    and (p_status is null or c.status = p_status)
    and (p_hidden is null or (c.details_hidden_at is not null) = p_hidden)
    and (p_reported is null or (
      exists (select 1 from private.moderation_cases mc where mc.claim_id = c.id)
    ) = p_reported)
    and (p_from is null or c.created_at >= p_from)
  order by c.created_at desc, c.id desc
  limit p_limit offset p_offset;
end; $$;
revoke all on function public.admin_list_claims(text, text, boolean, boolean, timestamptz, integer, integer) from public, anon, authenticated;
grant execute on function public.admin_list_claims(text, text, boolean, boolean, timestamptz, integer, integer) to authenticated;

create function public.admin_get_claim(p_claim_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare payload jsonb;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  if p_claim_id is null then raise exception 'Request not found.'; end if;
  select jsonb_build_object(
    'claim', jsonb_build_object(
      'id', c.id, 'status', c.status, 'details', c.details,
      'details_hidden_at', c.details_hidden_at, 'details_hidden_reason', c.details_hidden_reason,
      'hidden_original_details', (
        select e.snapshot->>'details' from private.moderation_evidence e
        where e.content_kind = 'claim_details' and e.content_id = c.id and e.restored_at is null
        order by e.created_at desc, e.id desc limit 1
      ),
      'created_at', c.created_at, 'updated_at', c.updated_at,
      'poster_confirmed_at', c.poster_confirmed_at, 'requester_confirmed_at', c.requester_confirmed_at,
      'message_count', (select count(*)::integer from public.claim_messages m where m.claim_id = c.id),
      'last_message_at', (select max(m.created_at) from public.claim_messages m where m.claim_id = c.id)
    ),
    'post', jsonb_build_object(
      'id', p.id, 'item', p.item, 'type', p.type, 'status', p.status,
      'hidden_at', p.hidden_at, 'created_at', p.created_at
    ),
    'poster', jsonb_build_object(
      'id', pp.id, 'first_name', pp.first_name, 'last_name', pp.last_name,
      'avatar_path', pp.avatar_path,
      'restriction_level', private.account_restriction_level(pp.id),
      'verified', coalesce(pu.email_confirmed_at is not null
        and lower(split_part(pu.email, '@', 2)) = 'cvsu.edu.ph'
        and split_part(pu.email, '@', 3) = '', false)
    ),
    'requester', jsonb_build_object(
      'id', rp.id, 'first_name', rp.first_name, 'last_name', rp.last_name,
      'avatar_path', rp.avatar_path,
      'restriction_level', private.account_restriction_level(rp.id),
      'verified', coalesce(ru.email_confirmed_at is not null
        and lower(split_part(ru.email, '@', 2)) = 'cvsu.edu.ph'
        and split_part(ru.email, '@', 3) = '', false)
    ),
    'handover', jsonb_build_object(
      'has_code', h.claim_id is not null,
      'created_at', h.created_at, 'expires_at', h.expires_at, 'verified_at', h.verified_at
    ),
    'cases', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', q.id, 'source_kind', q.source_kind, 'status', q.status, 'priority', q.priority,
        'reason', q.reason, 'reporter_name', q.reporter_name, 'created_at', q.created_at
      ) order by q.created_at desc, q.id desc)
      from private.v_moderation_queue q
      where q.claim_id = c.id
    ), '[]'::jsonb),
    'audit', coalesce((
      select jsonb_agg(jsonb_build_object(
        'action', a.action,
        'actor_name', coalesce(nullif(btrim(coalesce(aa.first_name, '') || ' ' || coalesce(aa.last_name, '')), ''), 'Administrator'),
        'detail', a.detail, 'case_id', a.case_id, 'created_at', a.created_at
      ) order by a.created_at desc, a.id desc)
      from (
        select * from private.admin_audit_log lg
        where (lg.entity_type = 'claim' and lg.entity_id = c.id)
          or lg.case_id in (select mc.id from private.moderation_cases mc where mc.claim_id = c.id)
        order by lg.created_at desc, lg.id desc limit 30
      ) a
      left join public.profiles aa on aa.id = a.actor_id
    ), '[]'::jsonb)
  ) into payload
  from public.post_claims c
  join public.posts p on p.id = c.post_id
  join public.profiles pp on pp.id = c.poster_id
  join public.profiles rp on rp.id = c.requester_id
  left join auth.users pu on pu.id = c.poster_id
  left join auth.users ru on ru.id = c.requester_id
  left join private.handover_codes h on h.claim_id = c.id
  where c.id = p_claim_id;
  if payload is null then raise exception 'Request not found.'; end if;
  return payload;
end; $$;
revoke all on function public.admin_get_claim(uuid) from public, anon, authenticated;
grant execute on function public.admin_get_claim(uuid) to authenticated;

create function public.admin_hide_claim_response(p_claim_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.post_claims%rowtype; reason_text text; evidence_id uuid;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  select * into c from public.post_claims where id = p_claim_id for update;
  if not found then raise exception 'Request not found.'; end if;
  reason_text := nullif(btrim(coalesce(p_reason, '')), '');
  if reason_text is null or char_length(reason_text) < 5 or char_length(reason_text) > 1000 then raise exception 'Enter a reason between 5 and 1000 characters.'; end if;
  if c.details_hidden_at is not null then raise exception 'This response is already hidden.'; end if;
  insert into private.moderation_evidence (case_id, content_kind, content_id, snapshot)
  values (null, 'claim_details', c.id, jsonb_build_object(
    'details', c.details, 'requester_id', c.requester_id, 'created_at', c.created_at
  )) returning id into evidence_id;
  update public.post_claims
  set details = '[Content hidden by an administrator]',
      details_hidden_at = now(), details_hidden_by = (select auth.uid()), details_hidden_reason = reason_text
  where id = c.id;
  insert into private.admin_audit_log (actor_id, action, entity_type, entity_id, detail)
  values ((select auth.uid()), 'content_hidden', 'claim', c.id, jsonb_build_object('reason', reason_text, 'evidence_id', evidence_id));
end; $$;
revoke all on function public.admin_hide_claim_response(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_hide_claim_response(uuid, text) to authenticated;

create function public.admin_restore_claim_response(p_claim_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.post_claims%rowtype; ev private.moderation_evidence%rowtype; reason_text text;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  select * into c from public.post_claims where id = p_claim_id for update;
  if not found then raise exception 'Request not found.'; end if;
  reason_text := nullif(btrim(coalesce(p_reason, '')), '');
  if reason_text is null or char_length(reason_text) < 5 or char_length(reason_text) > 1000 then raise exception 'Enter a reason between 5 and 1000 characters.'; end if;
  if c.details_hidden_at is null then raise exception 'This response is not hidden.'; end if;
  select * into ev from private.moderation_evidence
  where content_kind = 'claim_details' and content_id = c.id and restored_at is null
  order by created_at desc, id desc limit 1 for update;
  if not found then raise exception 'There is no hidden content to restore.'; end if;
  update public.post_claims
  set details = coalesce(ev.snapshot->>'details', details),
      details_hidden_at = null, details_hidden_by = null, details_hidden_reason = null
  where id = c.id;
  update private.moderation_evidence set restored_at = now(), restored_by = (select auth.uid()) where id = ev.id;
  insert into private.admin_audit_log (actor_id, action, entity_type, entity_id, case_id, detail)
  values ((select auth.uid()), 'content_restored', 'claim', c.id, ev.case_id, jsonb_build_object('reason', reason_text, 'evidence_id', ev.id));
end; $$;
revoke all on function public.admin_restore_claim_response(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_restore_claim_response(uuid, text) to authenticated;

-- Allow the report case screen and the item screens to restore content that
-- the other screen hid. Evidence is matched by the content it protects, not
-- only by the case that originally captured it.
create or replace function public.admin_restore_content(p_case_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare c private.moderation_cases%rowtype; cr public.chat_reports%rowtype; ev private.moderation_evidence%rowtype; reason_text text; target_kind text; target_id uuid;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  select * into c from private.moderation_cases where id = p_case_id for update;
  if not found then raise exception 'Case not found.'; end if;
  reason_text := nullif(btrim(coalesce(p_reason, '')), '');
  if reason_text is null or char_length(reason_text) < 5 or char_length(reason_text) > 1000 then raise exception 'Enter a reason between 5 and 1000 characters.'; end if;
  if c.source_kind = 'post_report' then
    target_kind := 'post'; target_id := c.post_id;
  elsif c.source_kind = 'chat_report' then
    select * into cr from public.chat_reports where id = c.chat_report_id;
    if not found then raise exception 'The reported content is no longer available.'; end if;
    if cr.content_kind = 'message' and cr.message_id is not null then
      target_kind := 'claim_message'; target_id := cr.message_id;
    else
      target_kind := 'claim_details'; target_id := cr.claim_id;
    end if;
  else
    raise exception 'There is no hidden content to restore.';
  end if;
  if target_id is null then raise exception 'There is no hidden content to restore.'; end if;
  select * into ev from private.moderation_evidence
  where content_kind = target_kind and content_id = target_id and restored_at is null
  order by created_at desc, id desc limit 1 for update;
  if not found then raise exception 'There is no hidden content to restore.'; end if;
  if ev.content_kind = 'post' then
    update public.posts set hidden_at = null, hidden_by = null, hidden_reason = null where id = ev.content_id;
  elsif ev.content_kind = 'claim_message' then
    update public.claim_messages set hidden_at = null, hidden_by = null, hidden_reason = null where id = ev.content_id;
  else
    update public.post_claims
    set details = coalesce(ev.snapshot->>'details', details),
        details_hidden_at = null, details_hidden_by = null, details_hidden_reason = null
    where id = ev.content_id;
  end if;
  update private.moderation_evidence set restored_at = now(), restored_by = (select auth.uid()) where id = ev.id;
  insert into private.admin_audit_log (actor_id, action, entity_type, entity_id, case_id, detail)
  values ((select auth.uid()), 'content_restored', 'moderation_case', c.id, c.id, jsonb_build_object('reason', reason_text, 'evidence_id', ev.id));
end; $$;
revoke all on function public.admin_restore_content(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_restore_content(uuid, text) to authenticated;

commit;
-- END MIGRATION 20261221000000_admin_items.sql

-- BEGIN MIGRATION 20261222000000_admin_audit_log.sql
begin;

create index if not exists admin_audit_log_action_created_idx
  on private.admin_audit_log (action, created_at desc, id desc);

create or replace function public.admin_list_audit_log(
  p_search text default null,
  p_action text default null,
  p_entity_type text default null,
  p_days integer default null,
  p_limit integer default 25,
  p_offset integer default 0
)
returns table (
  id bigint,
  actor_id uuid,
  actor_first_name text,
  actor_last_name text,
  actor_email text,
  action text,
  entity_type text,
  entity_id uuid,
  case_id uuid,
  detail jsonb,
  created_at timestamptz,
  total_count bigint
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_search text := nullif(btrim(p_search), '');
  v_action text := nullif(btrim(p_action), '');
  v_entity_type text := nullif(btrim(p_entity_type), '');
  v_days integer := case when p_days is not null and p_days > 0 then least(p_days, 365) else null end;
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  if not private.is_admin() then
    raise exception 'Admin access required.';
  end if;

  return query
  with filtered as (
    select
      l.id,
      l.actor_id,
      p.first_name as actor_first_name,
      p.last_name as actor_last_name,
      u.email::text as actor_email,
      l.action,
      l.entity_type,
      l.entity_id,
      l.case_id,
      l.detail,
      l.created_at
    from private.admin_audit_log l
    left join public.profiles p on p.id = l.actor_id
    left join auth.users u on u.id = l.actor_id
    where (v_action is null or l.action = v_action)
      and (v_entity_type is null or l.entity_type = v_entity_type)
      and (v_days is null or l.created_at >= now() - make_interval(days => v_days))
      and (
        v_search is null
        or coalesce(p.first_name, '') ilike '%' || v_search || '%'
        or coalesce(p.last_name, '') ilike '%' || v_search || '%'
        or coalesce(u.email::text, '') ilike '%' || v_search || '%'
        or l.action ilike '%' || v_search || '%'
        or l.entity_type ilike '%' || v_search || '%'
        or coalesce(l.entity_id::text, '') ilike '%' || v_search || '%'
        or coalesce(l.case_id::text, '') ilike '%' || v_search || '%'
        or coalesce(l.detail::text, '') ilike '%' || v_search || '%'
      )
  )
  select
    f.id,
    f.actor_id,
    f.actor_first_name,
    f.actor_last_name,
    f.actor_email,
    f.action,
    f.entity_type,
    f.entity_id,
    f.case_id,
    f.detail,
    f.created_at,
    count(*) over () as total_count
  from filtered f
  order by f.created_at desc, f.id desc
  limit v_limit
  offset v_offset;
end;
$$;

revoke all on function public.admin_list_audit_log(text, text, text, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.admin_list_audit_log(text, text, text, integer, integer, integer) to authenticated;

commit;
-- END MIGRATION 20261222000000_admin_audit_log.sql
-- BEGIN MIGRATION 20261223000000_admin_audit_log_filters.sql
begin;

-- The audit browser needs actor, case and single-record filters, and a list of
-- the actions and entity types that actually exist. Audit rows are immutable:
-- filtering never rewrites stored action or entity values.

create index if not exists admin_audit_actor_time
  on private.admin_audit_log (actor_id, created_at desc, id desc);

-- The previous six-argument function would remain as an overload otherwise.
drop function if exists public.admin_list_audit_log(text, text, text, integer, integer, integer);

create function public.admin_list_audit_log(
  p_search text default null,
  p_action text default null,
  p_entity_type text default null,
  p_actor_id uuid default null,
  p_case_id uuid default null,
  p_entity_id uuid default null,
  p_days integer default null,
  p_limit integer default 25,
  p_offset integer default 0
)
returns table (
  id bigint,
  actor_id uuid,
  actor_first_name text,
  actor_last_name text,
  actor_email text,
  action text,
  entity_type text,
  entity_id uuid,
  case_id uuid,
  detail jsonb,
  created_at timestamptz,
  total_count bigint
)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
  v_pattern text;
  v_action text := nullif(btrim(coalesce(p_action, '')), '');
  v_entity_type text := nullif(btrim(coalesce(p_entity_type, '')), '');
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  if p_offset is null or p_offset < 0 or p_offset > 100000 then raise exception 'Invalid offset.'; end if;
  if p_limit is null or p_limit < 1 or p_limit > 100 then raise exception 'Invalid limit.'; end if;
  if p_days is not null and (p_days < 1 or p_days > 365) then raise exception 'Invalid date range.'; end if;
  if v_search is not null and char_length(v_search) > 100 then raise exception 'Search is too long.'; end if;
  v_pattern := '%' || coalesce(v_search, '') || '%';
  return query
  select
    l.id,
    l.actor_id,
    p.first_name as actor_first_name,
    p.last_name as actor_last_name,
    u.email::text as actor_email,
    l.action,
    l.entity_type,
    l.entity_id,
    l.case_id,
    l.detail,
    l.created_at,
    count(*) over () as total_count
  from private.admin_audit_log l
  left join public.profiles p on p.id = l.actor_id
  left join auth.users u on u.id = l.actor_id
  where (v_action is null or l.action = v_action)
    and (v_entity_type is null
      or l.entity_type = v_entity_type
      or (l.entity_type = 'profile' and v_entity_type in ('profile', 'user'))
      or (l.entity_type = 'user' and v_entity_type in ('profile', 'user'))
      or (l.entity_type = 'claim' and v_entity_type in ('claim', 'post_claim'))
      or (l.entity_type = 'post_claim' and v_entity_type in ('claim', 'post_claim')))
    and (p_actor_id is null or l.actor_id = p_actor_id)
    and (p_case_id is null or l.case_id = p_case_id)
    and (p_entity_id is null or l.entity_id = p_entity_id)
    and (p_days is null or l.created_at >= now() - make_interval(days => p_days))
    and (
      v_search is null
      or coalesce(p.first_name, '') ilike v_pattern
      or coalesce(p.last_name, '') ilike v_pattern
      or (coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')) ilike v_pattern
      or coalesce(u.email::text, '') ilike v_pattern
      or l.action ilike v_pattern
      or l.entity_type ilike v_pattern
      or coalesce(l.entity_id::text, '') ilike v_pattern
      or coalesce(l.case_id::text, '') ilike v_pattern
      or coalesce(l.detail::text, '') ilike v_pattern
    )
  order by l.created_at desc, l.id desc
  limit p_limit
  offset p_offset;
end;
$$;

revoke all on function public.admin_list_audit_log(text, text, text, uuid, uuid, uuid, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.admin_list_audit_log(text, text, text, uuid, uuid, uuid, integer, integer, integer) to authenticated;

create function public.admin_get_audit_filter_options()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare payload jsonb;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  select jsonb_build_object(
    'actions', coalesce((
      select jsonb_agg(jsonb_build_object('value', a.action, 'count', a.entry_count) order by a.action)
      from (
        select action, count(*)::bigint as entry_count
        from private.admin_audit_log
        group by action
      ) a
    ), '[]'::jsonb),
    'entity_types', coalesce((
      select jsonb_agg(jsonb_build_object('value', e.entity_type, 'count', e.entry_count) order by e.entity_type)
      from (
        select entity_type, count(*)::bigint as entry_count
        from private.admin_audit_log
        group by entity_type
      ) e
    ), '[]'::jsonb)
  ) into payload;
  return payload;
end;
$$;

revoke all on function public.admin_get_audit_filter_options() from public, anon, authenticated;
grant execute on function public.admin_get_audit_filter_options() to authenticated;

commit;
-- END MIGRATION 20261223000000_admin_audit_log_filters.sql
-- BEGIN MIGRATION 20261224000000_account_notification_fixes.sql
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
-- END MIGRATION 20261224000000_account_notification_fixes.sql
-- BEGIN MIGRATION 20261225000000_account_warning_notifications.sql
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
-- END MIGRATION 20261225000000_account_warning_notifications.sql

-- BEGIN MIGRATION 20261225000000_post_report_categories.sql
-- Categorize post reports while retaining older reports and clients.
alter table public.post_reports add column category text not null default 'unspecified'
  check (category in ('fraud', 'harassment', 'inappropriate', 'spam', 'other', 'unspecified'));
grant insert (category) on public.post_reports to authenticated;

create or replace view private.v_moderation_queue as
select
  c.id, c.source_kind, c.status, c.priority, c.outcome, c.version,
  c.created_at, c.updated_at, c.resolved_at,
  c.post_id, c.claim_id, c.reporter_id, c.reported_user_id,
  coalesce(nullif(btrim(coalesce(rp.first_name, '') || ' ' || coalesce(rp.last_name, '')), ''), 'CVSU user') as reporter_name,
  case when up.id is null then null else coalesce(nullif(btrim(coalesce(up.first_name, '') || ' ' || coalesce(up.last_name, '')), ''), 'CVSU user') end as reported_name,
  coalesce(p.item, cp.item) as subject,
  coalesce(pr.reason, cr.reason, ha.explanation) as reason,
  coalesce(pr.category, cr.category) as category,
  cr.content_kind as content_kind,
  coalesce(pr.created_at, cr.created_at, ha.created_at) as source_created_at,
  p.hidden_at as post_hidden_at
from private.moderation_cases c
left join public.post_reports pr on pr.id = c.post_report_id
left join public.chat_reports cr on cr.id = c.chat_report_id
left join private.handover_appeals ha on ha.id = c.handover_appeal_id
left join public.posts p on p.id = c.post_id
left join public.post_claims cl on cl.id = c.claim_id
left join public.posts cp on cp.id = cl.post_id
left join public.profiles rp on rp.id = c.reporter_id
left join public.profiles up on up.id = c.reported_user_id;

create or replace function public.admin_get_case(p_case_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare payload jsonb;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  if p_case_id is null then raise exception 'Case not found.'; end if;
  select jsonb_build_object(
    'case', to_jsonb(c),
    'source', case c.source_kind
      when 'post_report' then jsonb_build_object(
        'kind', 'post_report', 'reason', pr.reason, 'category', pr.category, 'created_at', pr.created_at,
        'post', case when p.id is null then null else jsonb_build_object(
          'id', p.id, 'user_id', p.user_id, 'type', p.type, 'item', p.item,
          'description', p.description, 'status', p.status, 'created_at', p.created_at, 'hidden_at', p.hidden_at
        ) end
      )
      when 'chat_report' then jsonb_build_object(
        'kind', 'chat_report', 'reason', cr.reason, 'category', cr.category,
        'content_kind', cr.content_kind, 'content_snapshot', cr.content_snapshot, 'created_at', cr.created_at,
        'content_hidden_at', case when cr.content_kind = 'message'
          then (select m.hidden_at from public.claim_messages m where m.id = cr.message_id)
          else cl.details_hidden_at end
      )
      else jsonb_build_object(
        'kind', 'handover_appeal', 'explanation', ha.explanation, 'created_at', ha.created_at
      )
    end,
    'reporter', case when rp.id is null then null else jsonb_build_object('id', rp.id, 'first_name', rp.first_name, 'last_name', rp.last_name) end,
    'reported_user', case when up.id is null then null else jsonb_build_object('id', up.id, 'first_name', up.first_name, 'last_name', up.last_name) end,
    'claim', case when cl.id is null then null else jsonb_build_object(
      'id', cl.id, 'status', cl.status, 'post_item', cp.item, 'post_type', cp.type,
      'poster_id', cl.poster_id, 'requester_id', cl.requester_id, 'created_at', cl.created_at
    ) end,
    'related', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', q.id, 'source_kind', q.source_kind, 'status', q.status,
        'reason', q.reason, 'created_at', q.created_at
      ) order by q.created_at desc, q.id desc)
      from private.v_moderation_queue q
      where q.id <> c.id
        and ((c.claim_id is not null and q.claim_id = c.claim_id) or (c.post_id is not null and q.post_id = c.post_id))
    ), '[]'::jsonb),
    'comments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'author_id', m.author_id,
        'author_name', coalesce(nullif(btrim(coalesce(ap.first_name, '') || ' ' || coalesce(ap.last_name, '')), ''), 'Administrator'),
        'body', m.body, 'visibility', m.visibility, 'created_at', m.created_at
      ) order by m.created_at, m.id)
      from private.moderation_comments m
      left join public.profiles ap on ap.id = m.author_id
      where m.case_id = c.id
    ), '[]'::jsonb),
    'audit', coalesce((
      select jsonb_agg(jsonb_build_object(
        'action', a.action,
        'actor_name', case when aa.id is null then 'System' else coalesce(nullif(btrim(coalesce(aa.first_name, '') || ' ' || coalesce(aa.last_name, '')), ''), 'Administrator') end,
        'detail', a.detail, 'created_at', a.created_at
      ) order by a.created_at, a.id)
      from private.admin_audit_log a
      left join public.profiles aa on aa.id = a.actor_id
      where a.case_id = c.id
    ), '[]'::jsonb),
    'restrictions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'kind', r.kind, 'reason', r.reason, 'starts_at', r.starts_at,
        'ends_at', r.ends_at, 'revoked_at', r.revoked_at, 'created_at', r.created_at
      ) order by r.created_at desc)
      from private.account_restrictions r
      where r.user_id = c.reported_user_id
    ), '[]'::jsonb)
  ) into payload
  from private.moderation_cases c
  left join public.post_reports pr on pr.id = c.post_report_id
  left join public.chat_reports cr on cr.id = c.chat_report_id
  left join private.handover_appeals ha on ha.id = c.handover_appeal_id
  left join public.posts p on p.id = c.post_id
  left join public.post_claims cl on cl.id = c.claim_id
  left join public.posts cp on cp.id = cl.post_id
  left join public.profiles rp on rp.id = c.reporter_id
  left join public.profiles up on up.id = c.reported_user_id
  where c.id = p_case_id;
  if payload is null then raise exception 'Case not found.'; end if;
  return payload;
end; $$;
create or replace function public.list_my_reports(p_offset integer default 0)
returns table(id uuid, source_kind text, category text, reason text, status text, created_at timestamptz, reply text, replied_at timestamptz, claim_id uuid, post_id uuid, subject text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if private.is_account_suspended() then raise exception 'Your account is suspended.'; end if;
  if p_offset is null or p_offset < 0 or p_offset > 100000 then raise exception 'Invalid report offset.'; end if;
  return query
  select c.id, c.source_kind, nullif(coalesce(pr.category, cr.category), ''), coalesce(pr.reason, cr.reason, ha.explanation),
    c.status, c.created_at, response.body, response.created_at, c.claim_id, c.post_id,
    coalesce(p.item, cp.item)
  from private.moderation_cases c
  left join public.post_reports pr on pr.id = c.post_report_id
  left join public.chat_reports cr on cr.id = c.chat_report_id
  left join private.handover_appeals ha on ha.id = c.handover_appeal_id
  left join public.posts p on p.id = c.post_id
  left join public.post_claims cl on cl.id = c.claim_id
  left join public.posts cp on cp.id = cl.post_id
  left join lateral (
    select m.body, m.created_at from private.moderation_comments m
    where m.case_id = c.id and m.visibility = 'reporter'
    order by m.created_at desc, m.id desc limit 1
  ) response on true
  where c.reporter_id = (select auth.uid())
  order by c.created_at desc, c.id desc
  limit 30 offset p_offset;
end; $$;
create function public.admin_list_cases_by_category(
  p_status text default null,
  p_source text default null,
  p_priority text default null,
  p_offset integer default 0,
  p_limit integer default 30,
  p_category text default null
)
returns table(
  id uuid, source_kind text, status text, priority text, outcome text,
  reporter_id uuid, reporter_name text, reported_user_id uuid, reported_name text,
  subject text, reason text, category text, content_kind text,
  created_at timestamptz, updated_at timestamptz, version integer
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  if p_offset is null or p_offset < 0 or p_offset > 100000 then raise exception 'Invalid offset.'; end if;
  if p_limit is null or p_limit < 1 or p_limit > 100 then raise exception 'Invalid limit.'; end if;
  if p_status is not null and p_status not in ('submitted', 'in_review', 'resolved') then raise exception 'Invalid status.'; end if;
  if p_source is not null and p_source not in ('post_report', 'chat_report', 'handover_appeal') then raise exception 'Invalid source.'; end if;
  if p_priority is not null and p_priority not in ('low', 'normal', 'high', 'urgent') then raise exception 'Invalid priority.'; end if;
  if p_category is not null and p_category not in ('fraud', 'harassment', 'inappropriate', 'spam', 'other', 'unspecified') then raise exception 'Invalid category.'; end if;
  return query select q.id, q.source_kind, q.status, q.priority, q.outcome,
    q.reporter_id, q.reporter_name, q.reported_user_id, q.reported_name,
    q.subject, q.reason, q.category, q.content_kind, q.created_at, q.updated_at, q.version
  from private.v_moderation_queue q
  where (p_status is null or q.status = p_status)
    and (p_source is null or q.source_kind = p_source)
    and (p_priority is null or q.priority = p_priority)
    and (p_category is null or q.category = p_category)
  order by case q.priority when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end,
    q.created_at desc, q.id desc
  limit p_limit offset p_offset;
end; $$;
revoke all on function public.admin_list_cases_by_category(text, text, text, integer, integer, text) from public, anon, authenticated;
grant execute on function public.admin_list_cases_by_category(text, text, text, integer, integer, text) to authenticated;
-- END MIGRATION 20261225000000_post_report_categories.sql

-- BEGIN MIGRATION 20261226000000_session_revocation.sql
-- Revoke sessions using the same session records Supabase Auth removes on sign-out.
-- Existing access tokens remain valid until expiry.
create function public.revoke_my_session(p_session_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or p_session_id is null then raise exception 'Session not found.'; end if;
  if not exists (select 1 from auth.sessions where user_id = auth.uid() and id::text = (auth.jwt() ->> 'session_id')) then raise exception 'Current session is unavailable.'; end if;
  if p_session_id::text = (auth.jwt() ->> 'session_id') then raise exception 'Use sign out for the current session.'; end if;
  delete from auth.sessions where id = p_session_id and user_id = auth.uid();
  if not found then raise exception 'Session not found.'; end if;
end; $$;
revoke all on function public.revoke_my_session(uuid) from public, anon, authenticated;
grant execute on function public.revoke_my_session(uuid) to authenticated;

create function public.admin_revoke_sessions(p_user_id uuid, p_session_id uuid, p_reason text)
returns integer language plpgsql security definer set search_path = '' as $$
declare removed integer; reason_text text := btrim(coalesce(p_reason, ''));
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  if p_user_id is null or p_user_id = auth.uid() then raise exception 'Use your own account session controls.'; end if;
  if length(reason_text) < 5 or length(reason_text) > 1000 then raise exception 'Provide a reason between 5 and 1000 characters.'; end if;
  delete from auth.sessions where user_id = p_user_id and (p_session_id is null or id = p_session_id);
  get diagnostics removed = row_count;
  if removed = 0 then raise exception 'No matching sessions found.'; end if;
  insert into private.admin_audit_log (actor_id, action, entity_type, entity_id, detail)
  values (auth.uid(), 'sessions_revoked', 'profile', p_user_id,
    jsonb_build_object('session_id', p_session_id, 'count', removed, 'reason', reason_text));
  return removed;
end; $$;
revoke all on function public.admin_revoke_sessions(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.admin_revoke_sessions(uuid, uuid, text) to authenticated;
-- END MIGRATION 20261226000000_session_revocation.sql

-- BEGIN MIGRATION 20261227000000_accepted_request_messages.sql
-- Allow new private messages only during an accepted request. Existing messages remain readable.
create or replace function public.send_claim_message_unguarded(p_claim_id uuid, p_body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  c public.post_claims%rowtype; result_id uuid; sender uuid := auth.uid();
  current_time_at_send timestamptz; retry_at timestamptz; next_retry timestamptz;
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if p_body is null or char_length(trim(p_body)) not between 1 and 1000 then raise exception 'Enter a message of up to 1000 characters.'; end if;
  -- Serialize every send by this account, including sends to different requests.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(sender::text, 894273));
  select * into c from public.post_claims where id = p_claim_id for update;
  if not found or sender not in (c.poster_id, c.requester_id) then raise exception 'Request not found.'; end if;
  if c.status <> 'accepted' then raise exception 'Private messages are available only after the request is accepted.'; end if;
  if private.communication_blocked(c.poster_id, c.requester_id) then raise exception 'Communication is unavailable for this user.'; end if;
  current_time_at_send := pg_catalog.clock_timestamp();
  delete from private.claim_message_rate_events where sender_id = sender and sent_at <= current_time_at_send - interval '24 hours';
  select max(sent_at) + interval '5 seconds' into retry_at
    from private.claim_message_rate_events where sender_id = sender and sent_at > current_time_at_send - interval '5 seconds';
  select sent_at + interval '1 hour' into next_retry from private.claim_message_rate_events
    where sender_id = sender and claim_id = p_claim_id and sent_at > current_time_at_send - interval '1 hour'
    order by sent_at desc offset 19 limit 1;
  retry_at := greatest(retry_at, next_retry);
  select sent_at + interval '24 hours' into next_retry from private.claim_message_rate_events
    where sender_id = sender and sent_at > current_time_at_send - interval '24 hours'
    order by sent_at desc offset 59 limit 1;
  retry_at := greatest(retry_at, next_retry);
  if retry_at is not null then
    raise exception using message = 'MESSAGE_RATE_LIMIT', detail = greatest(1, ceil(extract(epoch from (retry_at - current_time_at_send)))::integer)::text;
  end if;
  insert into public.claim_messages (claim_id, sender_id, body) values (c.id, sender, private.mask_chat_profanity(trim(p_body))) returning id into result_id;
  insert into private.claim_message_rate_events (sender_id, claim_id, sent_at) values (sender, c.id, current_time_at_send);
  return result_id;
end; $$;
revoke all on function public.send_claim_message_unguarded(uuid, text) from public, anon, authenticated;
-- END MIGRATION 20261227000000_accepted_request_messages.sql

-- BEGIN MIGRATION 20261228000000_profile_onboarding.sql
begin;

-- Existing accounts retain access; new accounts complete setup after verification.
alter table public.profiles add column onboarding_completed boolean not null default false;
update public.profiles set onboarding_completed = true;

create table private.profile_contact (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  contact text not null check (contact ~ '^09[0-9]{9}$'),
  messenger text not null check (char_length(trim(messenger)) between 1 and 200)
);
revoke all on private.profile_contact from public, anon, authenticated;

create function public.get_my_profile_contact()
returns table(contact text, messenger text) language sql stable security definer set search_path = '' as $$
  select c.contact, c.messenger from private.profile_contact c
  where c.user_id = auth.uid() and coalesce(private.is_verified_cvsu_user(), false);
$$;
create function public.save_my_profile_contact(p_contact text, p_messenger text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if p_contact is null or p_contact !~ '^09[0-9]{9}$' then raise exception 'Enter an 11-digit Philippine mobile number starting with 09.'; end if;
  if p_messenger is null or char_length(trim(p_messenger)) not between 1 and 200 then raise exception 'Enter your Messenger account.'; end if;
  insert into private.profile_contact(user_id, contact, messenger) values (auth.uid(), p_contact, trim(p_messenger))
  on conflict (user_id) do update set contact = excluded.contact, messenger = excluded.messenger;
end; $$;
create function public.complete_profile_onboarding()
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if not exists (select 1 from private.profile_contact where user_id = auth.uid()) then raise exception 'Add your contact details before continuing.'; end if;
  update public.profiles set onboarding_completed = true where id = auth.uid();
end; $$;
revoke all on function public.get_my_profile_contact(), public.save_my_profile_contact(text,text), public.complete_profile_onboarding() from public, anon, authenticated;
grant execute on function public.get_my_profile_contact(), public.save_my_profile_contact(text,text), public.complete_profile_onboarding() to authenticated;
commit;
-- END MIGRATION 20261228000000_profile_onboarding.sql

-- BEGIN MIGRATION 20261229000000_mfa_enforcement.sql
begin;
-- Only enrolled users must present an AAL2 token. Do not expose factor details.
create function private.mfa_session_allowed() returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and (
    coalesce(auth.jwt()->>'aal', '') = 'aal2' or not exists (
      select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified'
    )
  );
$$;
revoke all on function private.mfa_session_allowed() from public, anon;
grant execute on function private.mfa_session_allowed() to authenticated;
create or replace function private.is_verified_cvsu_user()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from auth.users u
    where u.id = (select auth.uid())
      and u.email_confirmed_at is not null
      and lower(split_part(u.email, '@', 2)) = 'cvsu.edu.ph'
      and split_part(u.email, '@', 3) = ''
      and private.mfa_session_allowed()
  );
$$;
create or replace function public.get_my_sessions()
returns table (id uuid, user_agent text, created_at timestamptz, updated_at timestamptz, is_current boolean)
language sql security definer set search_path = ''
as $$
  select s.id, s.user_agent, s.created_at, s.updated_at,
    s.id::text = (auth.jwt() ->> 'session_id')
  from auth.sessions s
  where s.user_id = auth.uid() and private.mfa_session_allowed()
    and (s.not_after is null or s.not_after > now())
  order by (s.id::text = (auth.jwt() ->> 'session_id')) desc, s.updated_at desc nulls last;
$$;
create or replace function public.get_my_account_status()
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
  from current_level where private.mfa_session_allowed();
$$;
create or replace function public.revoke_my_session(p_session_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.mfa_session_allowed() then raise exception 'Two-factor verification is required.'; end if;
  if auth.uid() is null or p_session_id is null then raise exception 'Session not found.'; end if;
  if not exists (select 1 from auth.sessions where user_id = auth.uid() and id::text = (auth.jwt() ->> 'session_id')) then raise exception 'Current session is unavailable.'; end if;
  if p_session_id::text = (auth.jwt() ->> 'session_id') then raise exception 'Use sign out for the current session.'; end if;
  delete from auth.sessions where id = p_session_id and user_id = auth.uid();
  if not found then raise exception 'Session not found.'; end if;
end; $$;
create or replace function public.unregister_push_device(p_token text)
returns void language sql security definer set search_path = '' as $$
  delete from public.push_devices where token = p_token and user_id = auth.uid() and private.mfa_session_allowed();
$$;
-- Restrictive policies cover even permissive policy branches, including suspended users.
do $$ declare table_name text; begin
  foreach table_name in array array['profiles','posts','post_reports','post_claims','claim_messages','user_blocks','chat_reports','notifications','push_devices','claim_reopen_requests'] loop
    execute format('create policy require_mfa on public.%I as restrictive to authenticated using ((select private.mfa_session_allowed())) with check ((select private.mfa_session_allowed()))', table_name);
  end loop;
end; $$;
create policy foundit_require_mfa on storage.objects as restrictive to authenticated
  using (bucket_id not in ('avatars', 'post-images') or (select private.mfa_session_allowed()))
  with check (bucket_id not in ('avatars', 'post-images') or (select private.mfa_session_allowed()));
commit;
-- END MIGRATION 20261229000000_mfa_enforcement.sql
-- Keep private request text private from administrators. Admins still see the
-- reported message snapshot on a chat report, plus report metadata and the
-- hide/restore controls, but cannot read the opening response or other chat.
begin;

create or replace function public.admin_get_case(p_case_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare payload jsonb;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  if p_case_id is null then raise exception 'Case not found.'; end if;
  select jsonb_build_object(
    'case', to_jsonb(c),
    'source', case c.source_kind
      when 'post_report' then jsonb_build_object(
        'kind', 'post_report', 'reason', pr.reason, 'category', pr.category, 'created_at', pr.created_at,
        'post', case when p.id is null then null else jsonb_build_object(
          'id', p.id, 'user_id', p.user_id, 'type', p.type, 'item', p.item,
          'description', p.description, 'status', p.status, 'created_at', p.created_at, 'hidden_at', p.hidden_at
        ) end
      )
      when 'chat_report' then jsonb_build_object(
        'kind', 'chat_report', 'reason', cr.reason, 'category', cr.category,
        'content_kind', cr.content_kind,
        'content_snapshot', case when cr.content_kind = 'message' then cr.content_snapshot else null end,
        'created_at', cr.created_at,
        'content_hidden_at', case when cr.content_kind = 'message'
          then (select m.hidden_at from public.claim_messages m where m.id = cr.message_id)
          else cl.details_hidden_at end
      )
      else jsonb_build_object(
        'kind', 'handover_appeal', 'explanation', ha.explanation, 'created_at', ha.created_at
      )
    end,
    'reporter', case when rp.id is null then null else jsonb_build_object('id', rp.id, 'first_name', rp.first_name, 'last_name', rp.last_name) end,
    'reported_user', case when up.id is null then null else jsonb_build_object('id', up.id, 'first_name', up.first_name, 'last_name', up.last_name) end,
    'claim', case when cl.id is null then null else jsonb_build_object(
      'id', cl.id, 'status', cl.status, 'post_item', cp.item, 'post_type', cp.type,
      'poster_id', cl.poster_id, 'requester_id', cl.requester_id, 'created_at', cl.created_at
    ) end,
    'related', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', q.id, 'source_kind', q.source_kind, 'status', q.status,
        'reason', q.reason, 'created_at', q.created_at
      ) order by q.created_at desc, q.id desc)
      from private.v_moderation_queue q
      where q.id <> c.id
        and ((c.claim_id is not null and q.claim_id = c.claim_id) or (c.post_id is not null and q.post_id = c.post_id))
    ), '[]'::jsonb),
    'comments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'author_id', m.author_id,
        'author_name', coalesce(nullif(btrim(coalesce(ap.first_name, '') || ' ' || coalesce(ap.last_name, '')), ''), 'Administrator'),
        'body', m.body, 'visibility', m.visibility, 'created_at', m.created_at
      ) order by m.created_at, m.id)
      from private.moderation_comments m
      left join public.profiles ap on ap.id = m.author_id
      where m.case_id = c.id
    ), '[]'::jsonb),
    'audit', coalesce((
      select jsonb_agg(jsonb_build_object(
        'action', a.action,
        'actor_name', case when aa.id is null then 'System' else coalesce(nullif(btrim(coalesce(aa.first_name, '') || ' ' || coalesce(aa.last_name, '')), ''), 'Administrator') end,
        'detail', a.detail, 'created_at', a.created_at
      ) order by a.created_at, a.id)
      from private.admin_audit_log a
      left join public.profiles aa on aa.id = a.actor_id
      where a.case_id = c.id
    ), '[]'::jsonb),
    'restrictions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'kind', r.kind, 'reason', r.reason, 'starts_at', r.starts_at,
        'ends_at', r.ends_at, 'revoked_at', r.revoked_at, 'created_at', r.created_at
      ) order by r.created_at desc)
      from private.account_restrictions r
      where r.user_id = c.reported_user_id
    ), '[]'::jsonb)
  ) into payload
  from private.moderation_cases c
  left join public.post_reports pr on pr.id = c.post_report_id
  left join public.chat_reports cr on cr.id = c.chat_report_id
  left join private.handover_appeals ha on ha.id = c.handover_appeal_id
  left join public.posts p on p.id = c.post_id
  left join public.post_claims cl on cl.id = c.claim_id
  left join public.posts cp on cp.id = cl.post_id
  left join public.profiles rp on rp.id = c.reporter_id
  left join public.profiles up on up.id = c.reported_user_id
  where c.id = p_case_id;
  if payload is null then raise exception 'Case not found.'; end if;
  return payload;
end; $$;
revoke all on function public.admin_get_case(uuid) from public, anon, authenticated;
grant execute on function public.admin_get_case(uuid) to authenticated;

create or replace function public.admin_get_claim(p_claim_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare payload jsonb;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  if p_claim_id is null then raise exception 'Request not found.'; end if;
  select jsonb_build_object(
    'claim', jsonb_build_object(
      'id', c.id, 'status', c.status,
      -- Private request text is never exposed to admins. Only the placeholder
      -- on an already-hidden response is returned.
      'details', case when c.details_hidden_at is not null then c.details else null end,
      'details_hidden_at', c.details_hidden_at, 'details_hidden_reason', c.details_hidden_reason,
      'created_at', c.created_at, 'updated_at', c.updated_at,
      'poster_confirmed_at', c.poster_confirmed_at, 'requester_confirmed_at', c.requester_confirmed_at,
      'message_count', (select count(*)::integer from public.claim_messages m where m.claim_id = c.id),
      'last_message_at', (select max(m.created_at) from public.claim_messages m where m.claim_id = c.id)
    ),
    'post', jsonb_build_object(
      'id', p.id, 'item', p.item, 'type', p.type, 'status', p.status,
      'hidden_at', p.hidden_at, 'created_at', p.created_at
    ),
    'poster', jsonb_build_object(
      'id', pp.id, 'first_name', pp.first_name, 'last_name', pp.last_name,
      'avatar_path', pp.avatar_path,
      'restriction_level', private.account_restriction_level(pp.id),
      'verified', coalesce(pu.email_confirmed_at is not null
        and lower(split_part(pu.email, '@', 2)) = 'cvsu.edu.ph'
        and split_part(pu.email, '@', 3) = '', false)
    ),
    'requester', jsonb_build_object(
      'id', rp.id, 'first_name', rp.first_name, 'last_name', rp.last_name,
      'avatar_path', rp.avatar_path,
      'restriction_level', private.account_restriction_level(rp.id),
      'verified', coalesce(ru.email_confirmed_at is not null
        and lower(split_part(ru.email, '@', 2)) = 'cvsu.edu.ph'
        and split_part(ru.email, '@', 3) = '', false)
    ),
    'handover', jsonb_build_object(
      'has_code', h.claim_id is not null,
      'created_at', h.created_at, 'expires_at', h.expires_at, 'verified_at', h.verified_at
    ),
    'cases', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', q.id, 'source_kind', q.source_kind, 'status', q.status, 'priority', q.priority,
        'reason', q.reason, 'reporter_name', q.reporter_name, 'created_at', q.created_at
      ) order by q.created_at desc, q.id desc)
      from private.v_moderation_queue q
      where q.claim_id = c.id
    ), '[]'::jsonb),
    'audit', coalesce((
      select jsonb_agg(jsonb_build_object(
        'action', a.action,
        'actor_name', coalesce(nullif(btrim(coalesce(aa.first_name, '') || ' ' || coalesce(aa.last_name, '')), ''), 'Administrator'),
        'detail', a.detail, 'case_id', a.case_id, 'created_at', a.created_at
      ) order by a.created_at desc, a.id desc)
      from (
        select * from private.admin_audit_log lg
        where (lg.entity_type = 'claim' and lg.entity_id = c.id)
          or lg.case_id in (select mc.id from private.moderation_cases mc where mc.claim_id = c.id)
        order by lg.created_at desc, lg.id desc limit 30
      ) a
      left join public.profiles aa on aa.id = a.actor_id
    ), '[]'::jsonb)
  ) into payload
  from public.post_claims c
  join public.posts p on p.id = c.post_id
  join public.profiles pp on pp.id = c.poster_id
  join public.profiles rp on rp.id = c.requester_id
  left join auth.users pu on pu.id = c.poster_id
  left join auth.users ru on ru.id = c.requester_id
  left join private.handover_codes h on h.claim_id = c.id
  where c.id = p_claim_id;
  if payload is null then raise exception 'Request not found.'; end if;
  return payload;
end; $$;
revoke all on function public.admin_get_claim(uuid) from public, anon, authenticated;
grant execute on function public.admin_get_claim(uuid) to authenticated;

-- BEGIN MIGRATION 20261230000000_admin_chat_privacy.sql
-- Keep private request text private from administrators. Admins still see the
-- reported message snapshot on a chat report, plus report metadata and the
-- hide/restore controls, but cannot read the opening response or other chat.
begin;

create or replace function public.admin_get_case(p_case_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare payload jsonb;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  if p_case_id is null then raise exception 'Case not found.'; end if;
  select jsonb_build_object(
    'case', to_jsonb(c),
    'source', case c.source_kind
      when 'post_report' then jsonb_build_object(
        'kind', 'post_report', 'reason', pr.reason, 'category', pr.category, 'created_at', pr.created_at,
        'post', case when p.id is null then null else jsonb_build_object(
          'id', p.id, 'user_id', p.user_id, 'type', p.type, 'item', p.item,
          'description', p.description, 'status', p.status, 'created_at', p.created_at, 'hidden_at', p.hidden_at
        ) end
      )
      when 'chat_report' then jsonb_build_object(
        'kind', 'chat_report', 'reason', cr.reason, 'category', cr.category,
        'content_kind', cr.content_kind,
        'content_snapshot', case when cr.content_kind = 'message' then cr.content_snapshot else null end,
        'created_at', cr.created_at,
        'content_hidden_at', case when cr.content_kind = 'message'
          then (select m.hidden_at from public.claim_messages m where m.id = cr.message_id)
          else cl.details_hidden_at end
      )
      else jsonb_build_object(
        'kind', 'handover_appeal', 'explanation', ha.explanation, 'created_at', ha.created_at
      )
    end,
    'reporter', case when rp.id is null then null else jsonb_build_object('id', rp.id, 'first_name', rp.first_name, 'last_name', rp.last_name) end,
    'reported_user', case when up.id is null then null else jsonb_build_object('id', up.id, 'first_name', up.first_name, 'last_name', up.last_name) end,
    'claim', case when cl.id is null then null else jsonb_build_object(
      'id', cl.id, 'status', cl.status, 'post_item', cp.item, 'post_type', cp.type,
      'poster_id', cl.poster_id, 'requester_id', cl.requester_id, 'created_at', cl.created_at
    ) end,
    'related', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', q.id, 'source_kind', q.source_kind, 'status', q.status,
        'reason', q.reason, 'created_at', q.created_at
      ) order by q.created_at desc, q.id desc)
      from private.v_moderation_queue q
      where q.id <> c.id
        and ((c.claim_id is not null and q.claim_id = c.claim_id) or (c.post_id is not null and q.post_id = c.post_id))
    ), '[]'::jsonb),
    'comments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'author_id', m.author_id,
        'author_name', coalesce(nullif(btrim(coalesce(ap.first_name, '') || ' ' || coalesce(ap.last_name, '')), ''), 'Administrator'),
        'body', m.body, 'visibility', m.visibility, 'created_at', m.created_at
      ) order by m.created_at, m.id)
      from private.moderation_comments m
      left join public.profiles ap on ap.id = m.author_id
      where m.case_id = c.id
    ), '[]'::jsonb),
    'audit', coalesce((
      select jsonb_agg(jsonb_build_object(
        'action', a.action,
        'actor_name', case when aa.id is null then 'System' else coalesce(nullif(btrim(coalesce(aa.first_name, '') || ' ' || coalesce(aa.last_name, '')), ''), 'Administrator') end,
        'detail', a.detail, 'created_at', a.created_at
      ) order by a.created_at, a.id)
      from private.admin_audit_log a
      left join public.profiles aa on aa.id = a.actor_id
      where a.case_id = c.id
    ), '[]'::jsonb),
    'restrictions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'kind', r.kind, 'reason', r.reason, 'starts_at', r.starts_at,
        'ends_at', r.ends_at, 'revoked_at', r.revoked_at, 'created_at', r.created_at
      ) order by r.created_at desc)
      from private.account_restrictions r
      where r.user_id = c.reported_user_id
    ), '[]'::jsonb)
  ) into payload
  from private.moderation_cases c
  left join public.post_reports pr on pr.id = c.post_report_id
  left join public.chat_reports cr on cr.id = c.chat_report_id
  left join private.handover_appeals ha on ha.id = c.handover_appeal_id
  left join public.posts p on p.id = c.post_id
  left join public.post_claims cl on cl.id = c.claim_id
  left join public.posts cp on cp.id = cl.post_id
  left join public.profiles rp on rp.id = c.reporter_id
  left join public.profiles up on up.id = c.reported_user_id
  where c.id = p_case_id;
  if payload is null then raise exception 'Case not found.'; end if;
  return payload;
end; $$;
revoke all on function public.admin_get_case(uuid) from public, anon, authenticated;
grant execute on function public.admin_get_case(uuid) to authenticated;

create or replace function public.admin_get_claim(p_claim_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare payload jsonb;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  if p_claim_id is null then raise exception 'Request not found.'; end if;
  select jsonb_build_object(
    'claim', jsonb_build_object(
      'id', c.id, 'status', c.status,
      -- Private request text is never exposed to admins. Only the placeholder
      -- on an already-hidden response is returned.
      'details', case when c.details_hidden_at is not null then c.details else null end,
      'details_hidden_at', c.details_hidden_at, 'details_hidden_reason', c.details_hidden_reason,
      'created_at', c.created_at, 'updated_at', c.updated_at,
      'poster_confirmed_at', c.poster_confirmed_at, 'requester_confirmed_at', c.requester_confirmed_at,
      'message_count', (select count(*)::integer from public.claim_messages m where m.claim_id = c.id),
      'last_message_at', (select max(m.created_at) from public.claim_messages m where m.claim_id = c.id)
    ),
    'post', jsonb_build_object(
      'id', p.id, 'item', p.item, 'type', p.type, 'status', p.status,
      'hidden_at', p.hidden_at, 'created_at', p.created_at
    ),
    'poster', jsonb_build_object(
      'id', pp.id, 'first_name', pp.first_name, 'last_name', pp.last_name,
      'avatar_path', pp.avatar_path,
      'restriction_level', private.account_restriction_level(pp.id),
      'verified', coalesce(pu.email_confirmed_at is not null
        and lower(split_part(pu.email, '@', 2)) = 'cvsu.edu.ph'
        and split_part(pu.email, '@', 3) = '', false)
    ),
    'requester', jsonb_build_object(
      'id', rp.id, 'first_name', rp.first_name, 'last_name', rp.last_name,
      'avatar_path', rp.avatar_path,
      'restriction_level', private.account_restriction_level(rp.id),
      'verified', coalesce(ru.email_confirmed_at is not null
        and lower(split_part(ru.email, '@', 2)) = 'cvsu.edu.ph'
        and split_part(ru.email, '@', 3) = '', false)
    ),
    'handover', jsonb_build_object(
      'has_code', h.claim_id is not null,
      'created_at', h.created_at, 'expires_at', h.expires_at, 'verified_at', h.verified_at
    ),
    'cases', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', q.id, 'source_kind', q.source_kind, 'status', q.status, 'priority', q.priority,
        'reason', q.reason, 'reporter_name', q.reporter_name, 'created_at', q.created_at
      ) order by q.created_at desc, q.id desc)
      from private.v_moderation_queue q
      where q.claim_id = c.id
    ), '[]'::jsonb),
    'audit', coalesce((
      select jsonb_agg(jsonb_build_object(
        'action', a.action,
        'actor_name', coalesce(nullif(btrim(coalesce(aa.first_name, '') || ' ' || coalesce(aa.last_name, '')), ''), 'Administrator'),
        'detail', a.detail, 'case_id', a.case_id, 'created_at', a.created_at
      ) order by a.created_at desc, a.id desc)
      from (
        select * from private.admin_audit_log lg
        where (lg.entity_type = 'claim' and lg.entity_id = c.id)
          or lg.case_id in (select mc.id from private.moderation_cases mc where mc.claim_id = c.id)
        order by lg.created_at desc, lg.id desc limit 30
      ) a
      left join public.profiles aa on aa.id = a.actor_id
    ), '[]'::jsonb)
  ) into payload
  from public.post_claims c
  join public.posts p on p.id = c.post_id
  join public.profiles pp on pp.id = c.poster_id
  join public.profiles rp on rp.id = c.requester_id
  left join auth.users pu on pu.id = c.poster_id
  left join auth.users ru on ru.id = c.requester_id
  left join private.handover_codes h on h.claim_id = c.id
  where c.id = p_claim_id;
  if payload is null then raise exception 'Request not found.'; end if;
  return payload;
end; $$;
revoke all on function public.admin_get_claim(uuid) from public, anon, authenticated;
grant execute on function public.admin_get_claim(uuid) to authenticated;

commit;
-- END MIGRATION 20261230000000_admin_chat_privacy.sql
-- BEGIN MIGRATION 20261231000000_case_profile_contacts.sql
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
-- END MIGRATION 20261231000000_case_profile_contacts.sql
-- BEGIN MIGRATION 20261232000000_case_contact_fallback.sql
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
-- END MIGRATION 20261232000000_case_contact_fallback.sql

-- BEGIN MIGRATION 20261233000000_report_reporter_messages.sql
-- Reporters can continue the conversation with administrators from My reports.
-- Reporter messages are stored as reporter-visible case comments and notify the
-- active administrators. The latest administrator reply is still returned by
-- list_my_reports; reporter messages are read separately as a thread.
begin;

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'request_created', 'request_accepted', 'request_declined', 'request_cancelled',
  'handover_confirmed', 'handover_completed', 'message_received',
  'reopen_requested', 'reopen_accepted', 'reopen_declined',
  'report_reply', 'report_status_changed', 'moderation_case_created',
  'content_hidden', 'content_restored',
  'account_restricted', 'account_restriction_lifted', 'account_warned',
  'report_reporter_reply'
));

create or replace function public.list_my_reports(p_offset integer default 0)
returns table(id uuid, source_kind text, category text, reason text, status text, created_at timestamptz, reply text, replied_at timestamptz, claim_id uuid, post_id uuid, subject text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if private.is_account_suspended() then raise exception 'Your account is suspended.'; end if;
  if p_offset is null or p_offset < 0 or p_offset > 100000 then raise exception 'Invalid report offset.'; end if;
  return query
  select c.id, c.source_kind, nullif(coalesce(pr.category, cr.category), ''), coalesce(pr.reason, cr.reason, ha.explanation),
    c.status, c.created_at, response.body, response.created_at, c.claim_id, c.post_id,
    coalesce(p.item, cp.item)
  from private.moderation_cases c
  left join public.post_reports pr on pr.id = c.post_report_id
  left join public.chat_reports cr on cr.id = c.chat_report_id
  left join private.handover_appeals ha on ha.id = c.handover_appeal_id
  left join public.posts p on p.id = c.post_id
  left join public.post_claims cl on cl.id = c.claim_id
  left join public.posts cp on cp.id = cl.post_id
  left join lateral (
    select m.body, m.created_at from private.moderation_comments m
    where m.case_id = c.id and m.visibility = 'reporter' and m.author_id <> c.reporter_id
    order by m.created_at desc, m.id desc limit 1
  ) response on true
  where c.reporter_id = (select auth.uid())
  order by c.created_at desc, c.id desc
  limit 30 offset p_offset;
end; $$;
revoke all on function public.list_my_reports(integer) from public, anon, authenticated;
grant execute on function public.list_my_reports(integer) to authenticated;

create function public.get_my_report_thread(p_case_id uuid)
returns table(id uuid, body text, created_at timestamptz, from_admin boolean)
language plpgsql stable security definer set search_path = '' as $$
declare c private.moderation_cases%rowtype;
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if private.is_account_suspended() then raise exception 'Your account is suspended.'; end if;
  if p_case_id is null then raise exception 'Report not found.'; end if;
  select * into c from private.moderation_cases where id = p_case_id and reporter_id = (select auth.uid());
  if not found then raise exception 'Report not found.'; end if;
  return query
  select m.id, m.body, m.created_at, m.author_id <> c.reporter_id
  from private.moderation_comments m
  where m.case_id = c.id and m.visibility = 'reporter'
  order by m.created_at, m.id;
end; $$;
revoke all on function public.get_my_report_thread(uuid) from public, anon, authenticated;
grant execute on function public.get_my_report_thread(uuid) to authenticated;

create function public.reply_to_report(p_case_id uuid, p_body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c private.moderation_cases%rowtype; message_id uuid; body_text text; admin_id uuid;
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if private.is_account_suspended() then raise exception 'Your account is suspended.'; end if;
  if p_case_id is null then raise exception 'Report not found.'; end if;
  body_text := nullif(btrim(coalesce(p_body, '')), '');
  if body_text is null or char_length(body_text) > 4000 then raise exception 'Enter a message between 1 and 4000 characters.'; end if;
  select * into c from private.moderation_cases where id = p_case_id and reporter_id = (select auth.uid());
  if not found then raise exception 'Report not found.'; end if;
  insert into private.moderation_comments (case_id, author_id, body, visibility)
  values (c.id, (select auth.uid()), body_text, 'reporter')
  returning id into message_id;
  insert into private.admin_audit_log (actor_id, action, entity_type, entity_id, case_id, detail)
  values ((select auth.uid()), 'reporter_commented', 'moderation_case', c.id, c.id, jsonb_build_object('comment_id', message_id));
  for admin_id in
    select a.user_id from private.admin_users a
    where a.revoked_at is null and a.user_id <> (select auth.uid())
  loop
    insert into public.notifications (recipient_id, claim_id, case_id, kind)
    values (admin_id, c.claim_id, c.id, 'report_reporter_reply');
  end loop;
  return message_id;
end; $$;
revoke all on function public.reply_to_report(uuid, text) from public, anon, authenticated;
grant execute on function public.reply_to_report(uuid, text) to authenticated;

commit;
-- END MIGRATION 20261233000000_report_reporter_messages.sql

-- BEGIN MIGRATION 20261234000000_auto_case_reporter_replies.sql
-- Automatically post a reporter-visible response in private.moderation_comments
-- (and notify the reporter) when an administrator updates case status/outcome,
-- hides reported content, or restores reported content. Internal rationales
-- remain administrator-only.
begin;

create or replace function private.case_auto_reply_text(p_status text, p_outcome text)
returns text language sql immutable set search_path = '' as $$
  select case
    when p_status = 'submitted' then 'Your report has been reopened and returned to the submission queue.'
    when p_status = 'in_review' then 'An administrator is currently reviewing your report.'
    when p_status = 'resolved' then case p_outcome
      when 'no_action' then 'Your report was reviewed and resolved. No further action was needed.'
      when 'information_provided' then 'Your report was reviewed and resolved with the requested information.'
      when 'content_hidden' then 'Your report was reviewed and resolved. The reported content has been hidden.'
      when 'account_restricted' then 'Your report was reviewed and resolved. Appropriate account restrictions have been applied.'
      when 'account_suspended' then 'Your report was reviewed and resolved. The reported account has been suspended.'
      when 'escalated' then 'Your report was reviewed and has been escalated for further handling.'
      when 'duplicate' then 'Your report was resolved as a duplicate of an existing case.'
      else 'Your report has been reviewed and resolved by an administrator.'
    end
    else 'Your report has been updated by an administrator.'
  end;
$$;

create or replace function public.admin_update_case(
  p_case_id uuid,
  p_expected_version integer,
  p_status text default null,
  p_outcome text default null,
  p_priority text default null,
  p_reason text default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c private.moderation_cases%rowtype;
  new_status text;
  new_priority text;
  new_outcome text;
  reason_text text;
  auto_reply text;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  select * into c from private.moderation_cases where id = p_case_id for update;
  if not found then raise exception 'Case not found.'; end if;
  if p_expected_version is null or p_expected_version <> c.version then raise exception 'CASE_CONFLICT'; end if;
  new_status := coalesce(p_status, c.status);
  new_priority := coalesce(p_priority, c.priority);
  if new_status not in ('submitted', 'in_review', 'resolved') then raise exception 'Invalid status.'; end if;
  if new_priority not in ('low', 'normal', 'high', 'urgent') then raise exception 'Invalid priority.'; end if;
  if p_outcome is not null and p_outcome not in ('no_action', 'information_provided', 'content_hidden', 'account_restricted', 'account_suspended', 'escalated', 'duplicate', 'other') then raise exception 'Invalid outcome.'; end if;
  new_outcome := case when new_status = 'resolved' then coalesce(p_outcome, c.outcome) else null end;
  if new_status = 'resolved' and new_outcome is null then raise exception 'Choose an outcome before resolving.'; end if;
  reason_text := nullif(btrim(coalesce(p_reason, '')), '');
  if p_reason is not null and reason_text is not null and char_length(reason_text) > 1000 then raise exception 'Keep the note under 1000 characters.'; end if;
  update private.moderation_cases
  set status = new_status,
      priority = new_priority,
      outcome = new_outcome,
      resolved_at = case when new_status = 'resolved' then coalesce(c.resolved_at, now()) else null end,
      resolved_by = case when new_status = 'resolved' then coalesce(c.resolved_by, (select auth.uid())) else null end,
      version = c.version + 1
  where id = c.id;
  insert into private.admin_audit_log (actor_id, action, entity_type, entity_id, case_id, detail)
  values ((select auth.uid()), 'case_updated', 'moderation_case', c.id, c.id, jsonb_build_object(
    'from_status', c.status, 'to_status', new_status,
    'from_priority', c.priority, 'to_priority', new_priority,
    'from_outcome', c.outcome, 'to_outcome', new_outcome,
    'reason', reason_text
  ));
  if c.reporter_id is not null and (
    new_status is distinct from c.status
    or (new_status = 'resolved' and new_outcome is distinct from c.outcome)
  ) then
    auto_reply := private.case_auto_reply_text(new_status, new_outcome);
    insert into private.moderation_comments (case_id, author_id, body, visibility)
    values (c.id, (select auth.uid()), auto_reply, 'reporter');
    insert into public.notifications (recipient_id, claim_id, case_id, kind)
    values (
      c.reporter_id,
      c.claim_id,
      c.id,
      case when new_status is distinct from c.status then 'report_status_changed' else 'report_reply' end
    );
  end if;
  return public.admin_get_case(c.id);
end; $$;
revoke all on function public.admin_update_case(uuid, integer, text, text, text, text) from public, anon, authenticated;
grant execute on function public.admin_update_case(uuid, integer, text, text, text, text) to authenticated;

create or replace function public.admin_hide_content(p_case_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare c private.moderation_cases%rowtype; cr public.chat_reports%rowtype; m public.claim_messages%rowtype; cl public.post_claims%rowtype; reason_text text; evidence_id uuid;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  select * into c from private.moderation_cases where id = p_case_id for update;
  if not found then raise exception 'Case not found.'; end if;
  reason_text := nullif(btrim(coalesce(p_reason, '')), '');
  if reason_text is null or char_length(reason_text) < 5 or char_length(reason_text) > 1000 then raise exception 'Enter a reason between 5 and 1000 characters.'; end if;
  if c.source_kind = 'post_report' then
    if c.post_id is null then raise exception 'The reported post is no longer available.'; end if;
    if exists (select 1 from public.posts where id = c.post_id and hidden_at is not null) then raise exception 'This content is already hidden.'; end if;
    insert into private.moderation_evidence (case_id, content_kind, content_id, snapshot)
    select c.id, 'post', p.id, jsonb_build_object('item', p.item, 'description', p.description, 'type', p.type, 'status', p.status)
    from public.posts p where p.id = c.post_id returning id into evidence_id;
    update public.posts set hidden_at = now(), hidden_by = (select auth.uid()), hidden_reason = reason_text where id = c.post_id;
  elsif c.source_kind = 'chat_report' then
    select * into cr from public.chat_reports where id = c.chat_report_id;
    if not found then raise exception 'The reported content is no longer available.'; end if;
    if cr.content_kind = 'message' and cr.message_id is not null then
      select * into m from public.claim_messages where id = cr.message_id for update;
      if not found then raise exception 'The reported message is no longer available.'; end if;
      if m.hidden_at is not null then raise exception 'This content is already hidden.'; end if;
      insert into private.moderation_evidence (case_id, content_kind, content_id, snapshot)
      values (c.id, 'claim_message', m.id, jsonb_build_object('body', m.body, 'sender_id', m.sender_id, 'claim_id', m.claim_id, 'created_at', m.created_at))
      returning id into evidence_id;
      update public.claim_messages set hidden_at = now(), hidden_by = (select auth.uid()), hidden_reason = reason_text where id = m.id;
    else
      select * into cl from public.post_claims where id = cr.claim_id for update;
      if not found then raise exception 'The reported response is no longer available.'; end if;
      if cl.details_hidden_at is not null then raise exception 'This content is already hidden.'; end if;
      insert into private.moderation_evidence (case_id, content_kind, content_id, snapshot)
      values (c.id, 'claim_details', cl.id, jsonb_build_object('details', cl.details, 'requester_id', cl.requester_id, 'created_at', cl.created_at))
      returning id into evidence_id;
      update public.post_claims
      set details = '[Content hidden by an administrator]',
          details_hidden_at = now(), details_hidden_by = (select auth.uid()), details_hidden_reason = reason_text
      where id = cl.id;
    end if;
  else
    raise exception 'This case has no reportable content to hide.';
  end if;
  insert into private.admin_audit_log (actor_id, action, entity_type, entity_id, case_id, detail)
  values ((select auth.uid()), 'content_hidden', 'moderation_case', c.id, c.id, jsonb_build_object('reason', reason_text, 'evidence_id', evidence_id));
  if c.reporter_id is not null then
    insert into private.moderation_comments (case_id, author_id, body, visibility)
    values (c.id, (select auth.uid()), 'An administrator hid the reported content after reviewing your report.', 'reporter');
    insert into public.notifications (recipient_id, claim_id, case_id, kind)
    values (c.reporter_id, c.claim_id, c.id, 'report_reply');
  end if;
end; $$;
revoke all on function public.admin_hide_content(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_hide_content(uuid, text) to authenticated;

create or replace function public.admin_restore_content(p_case_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare c private.moderation_cases%rowtype; cr public.chat_reports%rowtype; ev private.moderation_evidence%rowtype; reason_text text; target_kind text; target_id uuid;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  select * into c from private.moderation_cases where id = p_case_id for update;
  if not found then raise exception 'Case not found.'; end if;
  reason_text := nullif(btrim(coalesce(p_reason, '')), '');
  if reason_text is null or char_length(reason_text) < 5 or char_length(reason_text) > 1000 then raise exception 'Enter a reason between 5 and 1000 characters.'; end if;
  if c.source_kind = 'post_report' then
    target_kind := 'post'; target_id := c.post_id;
  elsif c.source_kind = 'chat_report' then
    select * into cr from public.chat_reports where id = c.chat_report_id;
    if not found then raise exception 'The reported content is no longer available.'; end if;
    if cr.content_kind = 'message' and cr.message_id is not null then
      target_kind := 'claim_message'; target_id := cr.message_id;
    else
      target_kind := 'claim_details'; target_id := cr.claim_id;
    end if;
  else
    raise exception 'There is no hidden content to restore.';
  end if;
  if target_id is null then raise exception 'There is no hidden content to restore.'; end if;
  select * into ev from private.moderation_evidence
  where content_kind = target_kind and content_id = target_id and restored_at is null
  order by created_at desc, id desc limit 1 for update;
  if not found then raise exception 'There is no hidden content to restore.'; end if;
  if ev.content_kind = 'post' then
    update public.posts set hidden_at = null, hidden_by = null, hidden_reason = null where id = ev.content_id;
  elsif ev.content_kind = 'claim_message' then
    update public.claim_messages set hidden_at = null, hidden_by = null, hidden_reason = null where id = ev.content_id;
  else
    update public.post_claims
    set details = coalesce(ev.snapshot->>'details', details),
        details_hidden_at = null, details_hidden_by = null, details_hidden_reason = null
    where id = ev.content_id;
  end if;
  update private.moderation_evidence set restored_at = now(), restored_by = (select auth.uid()) where id = ev.id;
  insert into private.admin_audit_log (actor_id, action, entity_type, entity_id, case_id, detail)
  values ((select auth.uid()), 'content_restored', 'moderation_case', c.id, c.id, jsonb_build_object('reason', reason_text, 'evidence_id', ev.id));
  if c.reporter_id is not null then
    insert into private.moderation_comments (case_id, author_id, body, visibility)
    values (c.id, (select auth.uid()), 'An administrator restored the reported content after reviewing your report.', 'reporter');
    insert into public.notifications (recipient_id, claim_id, case_id, kind)
    values (c.reporter_id, c.claim_id, c.id, 'report_reply');
  end if;
end; $$;
revoke all on function public.admin_restore_content(uuid, text) from public, anon, authenticated;
grant execute on function public.admin_restore_content(uuid, text) to authenticated;

commit;
-- END MIGRATION 20261234000000_auto_case_reporter_replies.sql

-- BEGIN MIGRATION 20261235000000_system_bug_reports.sql
-- System bug reports submitted by users and triaged by administrators.
begin;

create table private.bug_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  category text not null check (category in ('ui_layout', 'notifications', 'messaging', 'posts', 'account', 'performance', 'other')),
  severity text not null default 'normal' check (severity in ('low', 'normal', 'high', 'critical')),
  title text not null check (char_length(btrim(title)) between 5 and 120),
  description text not null check (char_length(btrim(description)) between 10 and 2000),
  app_version text,
  platform text,
  device_info jsonb not null default '{}'::jsonb,
  status text not null default 'open' check (status in ('open', 'in_progress', 'resolved', 'closed')),
  resolution_note text,
  resolved_at timestamptz,
  resolved_by uuid references public.profiles(id) on delete set null,
  version integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index bug_reports_queue_idx on private.bug_reports(status, severity, created_at desc, id desc);
create index bug_reports_reporter_idx on private.bug_reports(reporter_id, created_at desc, id desc);
revoke all on private.bug_reports from public, anon, authenticated;

alter table public.notifications add column if not exists bug_report_id uuid references private.bug_reports(id) on delete cascade;
grant select (bug_report_id) on public.notifications to authenticated;
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'request_created', 'request_accepted', 'request_declined', 'request_cancelled',
  'handover_confirmed', 'handover_completed', 'message_received',
  'reopen_requested', 'reopen_accepted', 'reopen_declined',
  'report_reply', 'report_status_changed', 'moderation_case_created',
  'content_hidden', 'content_restored',
  'account_restricted', 'account_restriction_lifted', 'account_warned',
  'report_reporter_reply',
  'bug_report_created', 'bug_report_updated'
));

create function public.submit_bug_report(
  p_category text,
  p_severity text,
  p_title text,
  p_description text,
  p_app_version text default null,
  p_platform text default null,
  p_device_info jsonb default '{}'::jsonb
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  caller_id uuid := (select auth.uid());
  title_text text;
  desc_text text;
  bug_id uuid;
  recent_count integer;
  admin_id uuid;
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if private.is_account_suspended() then raise exception 'Your account is suspended.'; end if;
  if p_category not in ('ui_layout', 'notifications', 'messaging', 'posts', 'account', 'performance', 'other') then
    raise exception 'Choose a valid bug category.';
  end if;
  if coalesce(p_severity, 'normal') not in ('low', 'normal', 'high', 'critical') then
    raise exception 'Choose a valid severity level.';
  end if;
  title_text := nullif(btrim(coalesce(p_title, '')), '');
  if title_text is null or char_length(title_text) < 5 or char_length(title_text) > 120 then
    raise exception 'Enter a summary between 5 and 120 characters.';
  end if;
  desc_text := nullif(btrim(coalesce(p_description, '')), '');
  if desc_text is null or char_length(desc_text) < 10 or char_length(desc_text) > 2000 then
    raise exception 'Describe the bug in 10 to 2000 characters.';
  end if;
  select count(*) into recent_count
  from private.bug_reports
  where reporter_id = caller_id and created_at > now() - interval '24 hours';
  if recent_count >= 5 then
    raise exception 'You have reached the daily limit of 5 bug reports. Please try again later.';
  end if;
  insert into private.bug_reports (
    reporter_id, category, severity, title, description,
    app_version, platform, device_info
  ) values (
    caller_id,
    p_category,
    coalesce(p_severity, 'normal'),
    title_text,
    desc_text,
    nullif(left(btrim(coalesce(p_app_version, '')), 40), ''),
    nullif(left(btrim(coalesce(p_platform, '')), 40), ''),
    coalesce(p_device_info, '{}'::jsonb)
  ) returning id into bug_id;
  for admin_id in
    select a.user_id from private.admin_users a
    where a.revoked_at is null and a.user_id <> caller_id
  loop
    insert into public.notifications (recipient_id, bug_report_id, kind)
    values (admin_id, bug_id, 'bug_report_created');
  end loop;
  return bug_id;
end; $$;
revoke all on function public.submit_bug_report(text, text, text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.submit_bug_report(text, text, text, text, text, text, jsonb) to authenticated;

create function public.list_my_bug_reports(p_offset integer default 0)
returns table(
  id uuid,
  category text,
  severity text,
  title text,
  description text,
  status text,
  resolution_note text,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if private.is_account_suspended() then raise exception 'Your account is suspended.'; end if;
  if p_offset is null or p_offset < 0 or p_offset > 100000 then raise exception 'Invalid offset.'; end if;
  return query
  select b.id, b.category, b.severity, b.title, b.description, b.status, b.resolution_note, b.created_at, b.updated_at
  from private.bug_reports b
  where b.reporter_id = (select auth.uid())
  order by b.created_at desc, b.id desc
  limit 20 offset p_offset;
end; $$;
revoke all on function public.list_my_bug_reports(integer) from public, anon, authenticated;
grant execute on function public.list_my_bug_reports(integer) to authenticated;

create function public.admin_list_bug_reports(
  p_status text default null,
  p_severity text default null,
  p_search text default null,
  p_offset integer default 0,
  p_limit integer default 30
)
returns table(
  id uuid,
  category text,
  severity text,
  title text,
  status text,
  platform text,
  app_version text,
  reporter_id uuid,
  reporter_first_name text,
  reporter_last_name text,
  reporter_email text,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
declare
  search_term text := nullif(btrim(coalesce(p_search, '')), '');
  capped_limit integer := least(greatest(coalesce(p_limit, 30), 1), 100);
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  if p_status is not null and p_status not in ('open', 'in_progress', 'resolved', 'closed') then raise exception 'Invalid status filter.'; end if;
  if p_severity is not null and p_severity not in ('low', 'normal', 'high', 'critical') then raise exception 'Invalid severity filter.'; end if;
  if p_offset is null or p_offset < 0 or p_offset > 100000 then raise exception 'Invalid offset.'; end if;
  return query
  select
    b.id, b.category, b.severity, b.title, b.status, b.platform, b.app_version,
    b.reporter_id, p.first_name, p.last_name, u.email::text, b.created_at, b.updated_at
  from private.bug_reports b
  left join public.profiles p on p.id = b.reporter_id
  left join auth.users u on u.id = b.reporter_id
  where (p_status is null or b.status = p_status)
    and (p_severity is null or b.severity = p_severity)
    and (
      search_term is null
      or b.title ilike '%' || search_term || '%'
      or b.description ilike '%' || search_term || '%'
      or coalesce(u.email, '') ilike '%' || search_term || '%'
    )
  order by
    case b.severity when 'critical' then 0 when 'high' then 1 when 'normal' then 2 else 3 end,
    b.created_at desc, b.id desc
  limit capped_limit offset p_offset;
end; $$;
revoke all on function public.admin_list_bug_reports(text, text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.admin_list_bug_reports(text, text, text, integer, integer) to authenticated;

create function public.admin_get_bug_report(p_bug_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  b private.bug_reports%rowtype;
  reporter_row jsonb;
  audit_rows jsonb;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  select * into b from private.bug_reports where id = p_bug_id;
  if not found then raise exception 'Bug report not found.'; end if;
  select jsonb_build_object(
    'id', p.id, 'first_name', p.first_name, 'last_name', p.last_name, 'email', u.email
  ) into reporter_row
  from public.profiles p
  left join auth.users u on u.id = p.id
  where p.id = b.reporter_id;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', l.id,
    'action', l.action,
    'detail', l.detail,
    'created_at', l.created_at,
    'actor_name', coalesce(nullif(btrim(concat_ws(' ', ap.first_name, ap.last_name)), ''), au.email, 'Administrator')
  ) order by l.created_at desc, l.id desc), '[]'::jsonb)
  into audit_rows
  from private.admin_audit_log l
  left join public.profiles ap on ap.id = l.actor_id
  left join auth.users au on au.id = l.actor_id
  where l.entity_type = 'bug_report' and l.entity_id = b.id;
  return jsonb_build_object(
    'bug', to_jsonb(b),
    'reporter', reporter_row,
    'audit', audit_rows
  );
end; $$;
revoke all on function public.admin_get_bug_report(uuid) from public, anon, authenticated;
grant execute on function public.admin_get_bug_report(uuid) to authenticated;

create function public.admin_update_bug_report(
  p_bug_id uuid,
  p_expected_version integer,
  p_status text default null,
  p_severity text default null,
  p_resolution_note text default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  b private.bug_reports%rowtype;
  new_status text;
  new_severity text;
  note_text text;
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  select * into b from private.bug_reports where id = p_bug_id for update;
  if not found then raise exception 'Bug report not found.'; end if;
  if p_expected_version is null or p_expected_version <> b.version then raise exception 'BUG_CONFLICT'; end if;
  new_status := coalesce(p_status, b.status);
  new_severity := coalesce(p_severity, b.severity);
  if new_status not in ('open', 'in_progress', 'resolved', 'closed') then raise exception 'Invalid status.'; end if;
  if new_severity not in ('low', 'normal', 'high', 'critical') then raise exception 'Invalid severity.'; end if;
  note_text := case when p_resolution_note is null then b.resolution_note else nullif(btrim(p_resolution_note), '') end;
  if note_text is not null and char_length(note_text) > 1000 then raise exception 'Keep the resolution note under 1000 characters.'; end if;
  update private.bug_reports
  set status = new_status,
      severity = new_severity,
      resolution_note = note_text,
      resolved_at = case when new_status in ('resolved', 'closed') then coalesce(b.resolved_at, now()) else null end,
      resolved_by = case when new_status in ('resolved', 'closed') then coalesce(b.resolved_by, (select auth.uid())) else null end,
      version = b.version + 1,
      updated_at = now()
  where id = b.id;
  insert into private.admin_audit_log (actor_id, action, entity_type, entity_id, detail)
  values ((select auth.uid()), 'bug_report_updated', 'bug_report', b.id, jsonb_build_object(
    'from_status', b.status, 'to_status', new_status,
    'from_severity', b.severity, 'to_severity', new_severity,
    'resolution_note', note_text
  ));
  if new_status is distinct from b.status or (note_text is distinct from b.resolution_note and note_text is not null) then
    insert into public.notifications (recipient_id, bug_report_id, kind)
    values (b.reporter_id, b.id, 'bug_report_updated');
  end if;
  return public.admin_get_bug_report(b.id);
end; $$;
revoke all on function public.admin_update_bug_report(uuid, integer, text, text, text) from public, anon, authenticated;
grant execute on function public.admin_update_bug_report(uuid, integer, text, text, text) to authenticated;

commit;
-- END MIGRATION 20261235000000_system_bug_reports.sql


-- BEGIN MIGRATION 20261236000000_list_cache_revision.sql
begin;
-- A coarse transactional revision covers list membership, joined names and moderation.
-- A single row serializes increments, preventing committed changes from being missed.
create table private.list_cache_revision (id boolean primary key default true check (id), revision bigint not null default 0);
insert into private.list_cache_revision (id) values (true);
revoke all on private.list_cache_revision from public, anon, authenticated;
create function private.bump_list_cache_revision() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update private.list_cache_revision set revision = revision + 1 where id;
  return null;
end; $$;
revoke all on function private.bump_list_cache_revision() from public, anon, authenticated;
create trigger cache_revision_posts after insert or update or delete on public.posts for each statement execute function private.bump_list_cache_revision();
create trigger cache_revision_claims after insert or update or delete on public.post_claims for each statement execute function private.bump_list_cache_revision();
create trigger cache_revision_profiles after insert or update or delete on public.profiles for each statement execute function private.bump_list_cache_revision();
create trigger cache_revision_restrictions after insert or update or delete on private.account_restrictions for each statement execute function private.bump_list_cache_revision();
create function public.get_list_cache_revision() returns text language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not coalesce(private.is_verified_cvsu_user(), false) or not coalesce(private.mfa_session_allowed(), false) or coalesce(private.is_account_suspended(), false) then
    raise exception 'Account access is unavailable';
  end if;
  return (select revision::text from private.list_cache_revision where id);
end; $$;
revoke all on function public.get_list_cache_revision() from public, anon, authenticated;
grant execute on function public.get_list_cache_revision() to authenticated;
commit;
-- END MIGRATION 20261236000000_list_cache_revision.sql

-- BEGIN MIGRATION 20261236000000_warning_limits_and_no_lift.sql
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
-- END MIGRATION 20261236000000_warning_limits_and_no_lift.sql

-- BEGIN MIGRATION 20261237000000_admin_cache_revision.sql
begin;
-- Admin lists and dashboard include moderation data and audit activity.
create trigger cache_revision_cases after insert or update or delete on private.moderation_cases for each statement execute function private.bump_list_cache_revision();
create trigger cache_revision_audit after insert or update or delete on private.admin_audit_log for each statement execute function private.bump_list_cache_revision();
create trigger cache_revision_admins after insert or update or delete on private.admin_users for each statement execute function private.bump_list_cache_revision();
create trigger cache_revision_post_reports after insert or update or delete on public.post_reports for each statement execute function private.bump_list_cache_revision();
create trigger cache_revision_chat_reports after insert or update or delete on public.chat_reports for each statement execute function private.bump_list_cache_revision();
create trigger cache_revision_appeals after insert or update or delete on private.handover_appeals for each statement execute function private.bump_list_cache_revision();
create function public.get_admin_cache_revision() returns text language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(private.is_admin(), false) or not coalesce(private.mfa_session_allowed(), false) then
    raise exception 'Admin access required.';
  end if;
  return (select revision::text || ':' || current_date::text from private.list_cache_revision where id);
end; $$;
revoke all on function public.get_admin_cache_revision() from public, anon, authenticated;
grant execute on function public.get_admin_cache_revision() to authenticated;
commit;
-- END MIGRATION 20261237000000_admin_cache_revision.sql

-- BEGIN MIGRATION 20261238000000_notifications_realtime.sql
begin;
-- Only INSERT and UPDATE events are used by the client; recipient RLS remains in force.
do $$ begin
  if exists (select 1 from pg_catalog.pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_catalog.pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications') then
    alter publication supabase_realtime add table public.notifications (id, recipient_id, read_at);
  end if;
end $$;
commit;
-- END MIGRATION 20261238000000_notifications_realtime.sql

-- BEGIN MIGRATION 20261239000000_conversation_list.sql
begin;
-- Conversation inbox for the Messages tab. SECURITY INVOKER keeps every
-- existing row policy in force: participants only, hidden messages excluded,
-- suspended accounts and missing MFA see nothing.
create function public.list_my_conversations(p_limit integer default 30, p_offset integer default 0)
returns table (
  claim_id uuid,
  claim_status text,
  post_id uuid,
  post_item text,
  post_type text,
  is_poster boolean,
  other_id uuid,
  other_first_name text,
  other_last_name text,
  other_avatar_path text,
  last_message_body text,
  last_message_sender_id uuid,
  last_message_at timestamptz,
  unread_count integer,
  activity_at timestamptz
)
language sql stable security invoker set search_path = '' as $$
  select c.id, c.status, c.post_id, p.item, p.type,
    c.poster_id = (select auth.uid()),
    o.id, o.first_name, o.last_name, o.avatar_path,
    m.body, m.sender_id, m.created_at,
    coalesce(u.unread, 0)::integer,
    coalesce(m.created_at, c.updated_at)
  from public.post_claims c
  left join public.posts p on p.id = c.post_id
  left join public.profiles o on o.id = case when c.poster_id = (select auth.uid()) then c.requester_id else c.poster_id end
  left join lateral (
    select cm.body, cm.sender_id, cm.created_at
    from public.claim_messages cm
    where cm.claim_id = c.id
    order by cm.created_at desc, cm.id desc
    limit 1
  ) m on true
  left join lateral (
    select count(*) as unread
    from public.notifications n
    where n.recipient_id = (select auth.uid()) and n.claim_id = c.id
      and n.kind = 'message_received' and n.read_at is null
  ) u on true
  where (select auth.uid()) in (c.poster_id, c.requester_id)
    and (c.status = 'accepted' or m.created_at is not null)
  order by coalesce(m.created_at, c.updated_at) desc, c.id desc
  limit least(greatest(coalesce(p_limit, 30), 1), 100)
  offset greatest(coalesce(p_offset, 0), 0);
$$;
revoke all on function public.list_my_conversations(integer, integer) from public, anon;
grant execute on function public.list_my_conversations(integer, integer) to authenticated;
create index notifications_unread_claim_idx on public.notifications(recipient_id, claim_id)
  where read_at is null and kind = 'message_received';
commit;
-- END MIGRATION 20261239000000_conversation_list.sql

-- BEGIN MIGRATION 20261240000000_handover_status_and_proof.sql
begin;

-- 1. Feed handover status -----------------------------------------------------
-- One row per post while it has an accepted request, so the feed can embed and
-- filter by handover state. It reveals only what post details already shows
-- verified users (whether a handover is in progress), never who is involved.
create table public.post_handovers (
  post_id uuid primary key references public.posts(id) on delete cascade,
  started_at timestamptz not null default now()
);
alter table public.post_handovers enable row level security;
revoke all on public.post_handovers from public, anon, authenticated;
grant select (post_id, started_at) on public.post_handovers to authenticated;
-- The posts subquery applies the caller's own post visibility rules.
create policy post_handovers_read on public.post_handovers for select to authenticated
  using (coalesce(private.is_verified_cvsu_user(), false) and not coalesce(private.is_account_suspended(), false)
    and exists (select 1 from public.posts p where p.id = post_id));
create policy require_mfa on public.post_handovers as restrictive to authenticated
  using ((select private.mfa_session_allowed())) with check ((select private.mfa_session_allowed()));

create function private.sync_post_handover() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.status = 'accepted' and new.status <> 'accepted' then
    delete from public.post_handovers where post_id = old.post_id;
  end if;
  if new.status = 'accepted' and (tg_op = 'INSERT' or old.status is distinct from 'accepted') then
    insert into public.post_handovers(post_id) values (new.post_id) on conflict (post_id) do nothing;
  end if;
  return null;
end; $$;
revoke all on function private.sync_post_handover() from public, anon, authenticated;
create trigger sync_post_handover after insert or update of status on public.post_claims
  for each row execute function private.sync_post_handover();
insert into public.post_handovers(post_id, started_at)
  select c.post_id, c.updated_at from public.post_claims c where c.status = 'accepted'
  on conflict (post_id) do nothing;

-- 2. Handover proof photos ----------------------------------------------------
-- The giver uploads 1-3 photos to <uid>/<claim_id>/<random> in a private
-- bucket, then submits their paths with the handover code. The paths are
-- recorded in the same transaction as a successful verification; recorded
-- objects can no longer be deleted by clients, and no client may overwrite one.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('handover-proofs', 'handover-proofs', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
do $$
begin
  if exists (
    select 1 from storage.buckets
    where id = 'handover-proofs' and (
      public is distinct from false
      or name is distinct from id
      or file_size_limit is distinct from 10485760
      or allowed_mime_types is distinct from array['image/jpeg', 'image/png', 'image/webp']::text[]
    )
  ) then
    raise exception 'The existing handover-proofs bucket does not match the required private settings. Review it in Storage before rerunning.';
  end if;
end;
$$;

create table private.handover_proofs (
  id uuid primary key default gen_random_uuid(),
  claim_id uuid not null references public.post_claims(id) on delete cascade,
  uploader_id uuid not null references public.profiles(id) on delete cascade,
  image_paths text[] not null check (cardinality(image_paths) between 1 and 3),
  verified_at timestamptz not null default now()
);
create index handover_proofs_claim_idx on private.handover_proofs(claim_id, verified_at desc);
create index handover_proofs_paths_idx on private.handover_proofs using gin (image_paths);
revoke all on private.handover_proofs from public, anon, authenticated;

-- Evidence is append-only; only deletion of the request or account removes it.
create function private.prevent_handover_proof_update() returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'Handover proof cannot be changed.'; end; $$;
create trigger handover_proofs_immutable before update on private.handover_proofs
  for each row execute function private.prevent_handover_proof_update();

-- The giver: the finder hands the item over. On a lost post that is the
-- requester; on a found post it is the poster.
create function private.handover_giver(p_claim_id uuid) returns uuid language sql stable security definer set search_path = '' as $$
  select case when p.type = 'lost' then c.requester_id else c.poster_id end
  from public.post_claims c join public.posts p on p.id = c.post_id
  where c.id = p_claim_id;
$$;
revoke all on function private.handover_giver(uuid) from public, anon, authenticated;

create function private.can_upload_handover_proof(p_name text) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.is_verified_cvsu_user(), false)
    and not coalesce(private.is_account_limited(), false)
    and (storage.foldername(p_name))[1] = (select auth.uid())::text
    and exists (
      select 1 from public.post_claims c join public.posts p on p.id = c.post_id
      where c.id::text = (storage.foldername(p_name))[2]
        and c.status = 'accepted' and p.status = 'active'
        and (select auth.uid()) = case when p.type = 'lost' then c.requester_id else c.poster_id end
    );
$$;
create function private.can_read_handover_proof(p_name text) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.is_verified_cvsu_user(), false)
    and not coalesce(private.is_account_suspended(), false)
    and (
      (storage.foldername(p_name))[1] = (select auth.uid())::text
      or coalesce(private.is_admin(), false)
      or exists (
        select 1 from private.handover_proofs h join public.post_claims c on c.id = h.claim_id
        where h.image_paths @> array[p_name] and (select auth.uid()) in (c.poster_id, c.requester_id)
      )
    );
$$;
create function private.can_delete_handover_proof(p_name text) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.is_verified_cvsu_user(), false)
    and (storage.foldername(p_name))[1] = (select auth.uid())::text
    and not exists (select 1 from private.handover_proofs h where h.image_paths @> array[p_name]);
$$;
revoke all on function private.can_upload_handover_proof(text), private.can_read_handover_proof(text), private.can_delete_handover_proof(text) from public, anon, authenticated;
grant execute on function private.can_upload_handover_proof(text), private.can_read_handover_proof(text), private.can_delete_handover_proof(text) to authenticated;

create policy handover_proofs_read on storage.objects for select to authenticated
  using (bucket_id = 'handover-proofs' and (select private.can_read_handover_proof(name)));
create policy handover_proofs_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'handover-proofs' and (select private.can_upload_handover_proof(name)));
-- Unused uploads (for example after a wrong code) may be removed by their uploader.
create policy handover_proofs_delete_unused on storage.objects for delete to authenticated
  using (bucket_id = 'handover-proofs' and (select private.can_delete_handover_proof(name)));

drop policy foundit_require_mfa on storage.objects;
create policy foundit_require_mfa on storage.objects as restrictive to authenticated
  using (bucket_id not in ('avatars', 'post-images', 'handover-proofs') or (select private.mfa_session_allowed()))
  with check (bucket_id not in ('avatars', 'post-images', 'handover-proofs') or (select private.mfa_session_allowed()));

-- Verification now requires proof. The previous entry point stays callable only
-- from this wrapper, so older clients cannot verify without proof.
alter function public.verify_handover_code(uuid, text, text) rename to verify_handover_code_without_proof;
revoke all on function public.verify_handover_code_without_proof(uuid, text, text) from public, anon, authenticated;

create function public.verify_handover_code(p_claim_id uuid, p_code text default null, p_token text default null, p_proof_paths text[] default null)
returns text language plpgsql security definer set search_path = '' as $$
declare v_result text; v_path text; v_prefix text;
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if private.handover_giver(p_claim_id) is distinct from auth.uid() then raise exception 'This handover is unavailable.'; end if;
  if p_proof_paths is null or cardinality(p_proof_paths) = 0 then raise exception 'HANDOVER_PROOF_REQUIRED'; end if;
  if cardinality(p_proof_paths) > 3 or (select count(distinct x) from unnest(p_proof_paths) x) <> cardinality(p_proof_paths) then raise exception 'HANDOVER_PROOF_INVALID'; end if;
  v_prefix := auth.uid()::text || '/' || p_claim_id::text || '/';
  foreach v_path in array p_proof_paths loop
    if v_path is null or left(v_path, length(v_prefix)) <> v_prefix
      or not exists (select 1 from storage.objects o where o.bucket_id = 'handover-proofs' and o.name = v_path)
      or exists (select 1 from private.handover_proofs h where h.image_paths @> array[v_path]) then
      raise exception 'HANDOVER_PROOF_INVALID';
    end if;
  end loop;
  v_result := public.verify_handover_code_without_proof(p_claim_id, p_code, p_token);
  if v_result = 'verified' then
    insert into private.handover_proofs(claim_id, uploader_id, image_paths) values (p_claim_id, auth.uid(), p_proof_paths);
  end if;
  return v_result;
end; $$;
revoke all on function public.verify_handover_code(uuid, text, text, text[]) from public, anon;
grant execute on function public.verify_handover_code(uuid, text, text, text[]) to authenticated;

-- Participants and administrators can list a request's verified proof.
create function public.get_handover_proofs(p_claim_id uuid)
returns table (id uuid, uploader_id uuid, image_paths text[], verified_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(private.is_verified_cvsu_user(), false) or coalesce(private.is_account_suspended(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if not coalesce(private.is_admin(), false) and not exists (
    select 1 from public.post_claims c where c.id = p_claim_id and auth.uid() in (c.poster_id, c.requester_id)
  ) then raise exception 'Request not found.'; end if;
  return query select h.id, h.uploader_id, h.image_paths, h.verified_at
    from private.handover_proofs h where h.claim_id = p_claim_id order by h.verified_at desc;
end; $$;
revoke all on function public.get_handover_proofs(uuid) from public, anon;
grant execute on function public.get_handover_proofs(uuid) to authenticated;

commit;
-- END MIGRATION 20261240000000_handover_status_and_proof.sql

-- BEGIN MIGRATION 20261241000000_action_notes.sql
begin;
-- Optional note left with a request action (accept, decline, cancel, handover
-- verification, receipt). It is stored as a labelled conversation message in
-- the same transaction as the action, so a failed action leaves no note and a
-- rejected note undoes the action.
alter table public.claim_messages add column action_kind text
  check (action_kind in ('accepted', 'declined', 'cancelled', 'handover_verified', 'handover_completed'));

-- Notes bypass the accepted-only and per-message rate rules because each one
-- is tied to a single state change, which the request rules already limit.
-- Blocks, account limits, length and the word filter still apply.
create function private.add_action_note(p_claim_id uuid, p_kind text, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.post_claims%rowtype; sender uuid := auth.uid();
begin
  if p_note is null or trim(p_note) = '' then return; end if;
  if char_length(trim(p_note)) > 500 then raise exception 'ACTION_NOTE_TOO_LONG'; end if;
  if coalesce(private.is_account_limited(), false) then raise exception 'ACTION_NOTE_RESTRICTED'; end if;
  select * into c from public.post_claims where id = p_claim_id;
  if not found or sender is null or sender not in (c.poster_id, c.requester_id) then raise exception 'Request not found.'; end if;
  if private.communication_blocked(c.poster_id, c.requester_id) then raise exception 'ACTION_NOTE_BLOCKED'; end if;
  insert into public.claim_messages(claim_id, sender_id, body, action_kind)
    values (c.id, sender, private.mask_chat_profanity(trim(p_note)), p_kind);
end; $$;
revoke all on function private.add_action_note(uuid, text, text) from public, anon, authenticated;

create function private.check_action_note(p_note text) returns void language plpgsql immutable set search_path = '' as $$
begin
  if p_note is not null and char_length(trim(p_note)) > 500 then raise exception 'ACTION_NOTE_TOO_LONG'; end if;
end; $$;
revoke all on function private.check_action_note(text) from public, anon, authenticated;

create function public.transition_post_claim_with_note(p_claim_id uuid, p_action text, p_note text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare v_kind text; v_result text;
begin
  v_kind := case p_action when 'accept' then 'accepted' when 'reject' then 'declined' when 'cancel' then 'cancelled' end;
  if v_kind is null then raise exception 'This action is not available for this request.'; end if;
  perform private.check_action_note(p_note);
  v_result := public.transition_post_claim(p_claim_id, p_action);
  perform private.add_action_note(p_claim_id, v_kind, p_note);
  return v_result;
end; $$;
revoke all on function public.transition_post_claim_with_note(uuid, text, text) from public, anon;
grant execute on function public.transition_post_claim_with_note(uuid, text, text) to authenticated;

create function public.complete_handover_with_note(p_claim_id uuid, p_note text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare v_result text;
begin
  perform private.check_action_note(p_note);
  v_result := public.complete_handover(p_claim_id);
  perform private.add_action_note(p_claim_id, 'handover_completed', p_note);
  return v_result;
end; $$;
revoke all on function public.complete_handover_with_note(uuid, text) from public, anon;
grant execute on function public.complete_handover_with_note(uuid, text) to authenticated;

-- Code verification gains the same optional note, recorded only when verified.
drop function public.verify_handover_code(uuid, text, text, text[]);
create function public.verify_handover_code(p_claim_id uuid, p_code text default null, p_token text default null, p_proof_paths text[] default null, p_note text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare v_result text; v_path text; v_prefix text;
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if private.handover_giver(p_claim_id) is distinct from auth.uid() then raise exception 'This handover is unavailable.'; end if;
  perform private.check_action_note(p_note);
  if p_proof_paths is null or cardinality(p_proof_paths) = 0 then raise exception 'HANDOVER_PROOF_REQUIRED'; end if;
  if cardinality(p_proof_paths) > 3 or (select count(distinct x) from unnest(p_proof_paths) x) <> cardinality(p_proof_paths) then raise exception 'HANDOVER_PROOF_INVALID'; end if;
  v_prefix := auth.uid()::text || '/' || p_claim_id::text || '/';
  foreach v_path in array p_proof_paths loop
    if v_path is null or left(v_path, length(v_prefix)) <> v_prefix
      or not exists (select 1 from storage.objects o where o.bucket_id = 'handover-proofs' and o.name = v_path)
      or exists (select 1 from private.handover_proofs h where h.image_paths @> array[v_path]) then
      raise exception 'HANDOVER_PROOF_INVALID';
    end if;
  end loop;
  v_result := public.verify_handover_code_without_proof(p_claim_id, p_code, p_token);
  if v_result = 'verified' then
    insert into private.handover_proofs(claim_id, uploader_id, image_paths) values (p_claim_id, auth.uid(), p_proof_paths);
    perform private.add_action_note(p_claim_id, 'handover_verified', p_note);
  end if;
  return v_result;
end; $$;
revoke all on function public.verify_handover_code(uuid, text, text, text[], text) from public, anon;
grant execute on function public.verify_handover_code(uuid, text, text, text[], text) to authenticated;
commit;
-- END MIGRATION 20261241000000_action_notes.sql

-- BEGIN MIGRATION 20261242000000_owner_meetup_proof.sql
begin;
-- Handover order: request sent -> poster accepts -> proof of meetup -> handed over.
-- The owner (the person who lost the item) takes 1-3 meetup photos before their
-- handover code is issued. The finder scans or enters that code, which locks the
-- photos and completes the handover in one step. Handovers already verified by
-- the finder under the earlier order still finish with complete_handover.

-- The owner receives the item: the poster of a lost post, the requester on a found post.
create function private.handover_owner(p_claim_id uuid) returns uuid language sql stable security definer set search_path = '' as $$
  select case when p.type = 'lost' then c.poster_id else c.requester_id end
  from public.post_claims c join public.posts p on p.id = c.post_id
  where c.id = p_claim_id;
$$;
revoke all on function private.handover_owner(uuid) from public, anon, authenticated;

-- Meetup photos and an optional owner message wait with the issued code until it is verified.
alter table private.handover_codes
  add column proof_paths text[] check (proof_paths is null or cardinality(proof_paths) between 1 and 3),
  add column owner_note text check (owner_note is null or char_length(owner_note) between 1 and 500);

-- Only the owner may upload meetup photos now.
create or replace function private.can_upload_handover_proof(p_name text) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.is_verified_cvsu_user(), false)
    and not coalesce(private.is_account_limited(), false)
    and (storage.foldername(p_name))[1] = (select auth.uid())::text
    and exists (
      select 1 from public.post_claims c join public.posts p on p.id = c.post_id
      where c.id::text = (storage.foldername(p_name))[2]
        and c.status = 'accepted' and p.status = 'active'
        and (select auth.uid()) = case when p.type = 'lost' then c.poster_id else c.requester_id end
    );
$$;
-- Photos attached to an issued code cannot be removed before the code is used or replaced.
create or replace function private.can_delete_handover_proof(p_name text) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.is_verified_cvsu_user(), false)
    and (storage.foldername(p_name))[1] = (select auth.uid())::text
    and not exists (select 1 from private.handover_proofs h where h.image_paths @> array[p_name])
    and not exists (select 1 from private.handover_codes k where k.proof_paths @> array[p_name]);
$$;

-- Notes in one transaction keep the order they were written in.
create or replace function private.add_action_note(p_claim_id uuid, p_kind text, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.post_claims%rowtype; sender uuid := auth.uid();
begin
  if p_note is null or trim(p_note) = '' then return; end if;
  if char_length(trim(p_note)) > 500 then raise exception 'ACTION_NOTE_TOO_LONG'; end if;
  if coalesce(private.is_account_limited(), false) then raise exception 'ACTION_NOTE_RESTRICTED'; end if;
  select * into c from public.post_claims where id = p_claim_id;
  if not found or sender is null or sender not in (c.poster_id, c.requester_id) then raise exception 'Request not found.'; end if;
  if private.communication_blocked(c.poster_id, c.requester_id) then raise exception 'ACTION_NOTE_BLOCKED'; end if;
  insert into public.claim_messages(claim_id, sender_id, body, action_kind, created_at)
    values (c.id, sender, private.mask_chat_profanity(trim(p_note)), p_kind, clock_timestamp());
end; $$;

-- Issuing a code now requires the owner's meetup photos.
alter function public.generate_handover_code(uuid) rename to generate_handover_code_without_proof;
revoke all on function public.generate_handover_code_without_proof(uuid) from public, anon, authenticated;

create function public.generate_handover_code(p_claim_id uuid, p_proof_paths text[] default null, p_note text default null)
returns table (code text, token text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare v_path text; v_prefix text; v_paths text[]; v_existing text[]; v_note text := nullif(trim(p_note), ''); r record;
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if private.handover_owner(p_claim_id) is distinct from auth.uid() then raise exception 'This handover is unavailable.'; end if;
  perform private.require_safe_claim(p_claim_id);
  perform private.check_action_note(v_note);
  if v_note is not null then
    if coalesce(private.is_account_limited(), false) then raise exception 'ACTION_NOTE_RESTRICTED'; end if;
  end if;
  select k.proof_paths into v_existing from private.handover_codes k where k.claim_id = p_claim_id and k.verified_at is null;
  -- A new code may reuse the photos attached to the previous one.
  v_paths := coalesce(nullif(p_proof_paths, '{}'::text[]), v_existing);
  if v_paths is null or cardinality(v_paths) = 0 then raise exception 'HANDOVER_PROOF_REQUIRED'; end if;
  if cardinality(v_paths) > 3 or (select count(distinct x) from unnest(v_paths) x) <> cardinality(v_paths) then raise exception 'HANDOVER_PROOF_INVALID'; end if;
  v_prefix := auth.uid()::text || '/' || p_claim_id::text || '/';
  foreach v_path in array v_paths loop
    if v_path is null or left(v_path, length(v_prefix)) <> v_prefix
      or not exists (select 1 from storage.objects o where o.bucket_id = 'handover-proofs' and o.name = v_path)
      or exists (select 1 from private.handover_proofs h where h.image_paths @> array[v_path]) then
      raise exception 'HANDOVER_PROOF_INVALID';
    end if;
  end loop;
  select * into r from public.generate_handover_code_without_proof(p_claim_id) g;
  update private.handover_codes k set proof_paths = v_paths, owner_note = coalesce(v_note, k.owner_note) where k.claim_id = p_claim_id;
  return query select r.code, r.token, r.expires_at;
end; $$;
revoke all on function public.generate_handover_code(uuid, text[], text) from public, anon;
grant execute on function public.generate_handover_code(uuid, text[], text) to authenticated;

-- The owner's sheet shows how many meetup photos the current code carries.
alter function public.get_handover_code_status(uuid) rename to get_handover_code_status_without_proof;
revoke all on function public.get_handover_code_status_without_proof(uuid) from public, anon, authenticated;
create function public.get_handover_code_status(p_claim_id uuid)
returns table(expires_at timestamptz, next_available_at timestamptz, verified boolean, server_time timestamptz, proof_count integer)
language plpgsql security definer set search_path = '' as $$
begin
  return query select s.expires_at, s.next_available_at, s.verified, s.server_time,
    coalesce((select cardinality(k.proof_paths) from private.handover_codes k where k.claim_id = p_claim_id and k.verified_at is null), 0)
    from public.get_handover_code_status_without_proof(p_claim_id) s;
end; $$;
revoke all on function public.get_handover_code_status(uuid) from public, anon;
grant execute on function public.get_handover_code_status(uuid) to authenticated;

-- Marks both participants as confirmed and the item as returned.
create function private.finish_handover(p_claim_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare c public.post_claims%rowtype; t timestamptz := clock_timestamp();
begin
  select * into c from public.post_claims where id = p_claim_id for update;
  update public.post_claims set status = 'completed', poster_confirmed_at = coalesce(poster_confirmed_at, t),
    requester_confirmed_at = coalesce(requester_confirmed_at, t), updated_at = t where id = c.id;
  update public.post_claims set status = 'cancelled', updated_at = t where post_id = c.post_id and status = 'pending';
  update public.posts set status = 'returned' where id = c.post_id;
end; $$;
revoke all on function private.finish_handover(uuid) from public, anon, authenticated;

-- The finder verifies the owner's code; this locks the meetup photos and completes the handover.
drop function public.verify_handover_code(uuid, text, text, text[], text);
create function public.verify_handover_code(p_claim_id uuid, p_code text default null, p_token text default null, p_note text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare v_result text; v_path text; v_paths text[]; v_owner uuid; v_owner_note text; v_issued_at timestamptz;
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if private.handover_giver(p_claim_id) is distinct from auth.uid() then raise exception 'This handover is unavailable.'; end if;
  perform private.require_safe_claim(p_claim_id);
  perform private.check_action_note(p_note);
  select k.proof_paths, k.owner_note, k.created_at into v_paths, v_owner_note, v_issued_at from private.handover_codes k where k.claim_id = p_claim_id and k.verified_at is null;
  -- A code issued before meetup photos were required cannot complete the handover.
  if v_paths is null then return 'expired'; end if;
  v_result := public.verify_handover_code_without_proof(p_claim_id, p_code, p_token);
  if v_result <> 'verified' then return v_result; end if;
  foreach v_path in array v_paths loop
    if not exists (select 1 from storage.objects o where o.bucket_id = 'handover-proofs' and o.name = v_path) then raise exception 'HANDOVER_PROOF_INVALID'; end if;
  end loop;
  v_owner := private.handover_owner(p_claim_id);
  insert into private.handover_proofs(claim_id, uploader_id, image_paths) values (p_claim_id, v_owner, v_paths);
  -- The owner's note is dated when they issued the code, so it precedes the finder's note.
  if v_owner_note is not null then
    insert into public.claim_messages(claim_id, sender_id, body, action_kind, created_at)
      values (p_claim_id, v_owner, private.mask_chat_profanity(v_owner_note), 'handover_completed', v_issued_at);
  end if;
  perform private.add_action_note(p_claim_id, 'handover_verified', p_note);
  perform private.finish_handover(p_claim_id);
  return 'completed';
end; $$;
revoke all on function public.verify_handover_code(uuid, text, text, text) from public, anon;
grant execute on function public.verify_handover_code(uuid, text, text, text) to authenticated;
commit;
-- END MIGRATION 20261242000000_owner_meetup_proof.sql

-- BEGIN MIGRATION 20261243000000_pinned_post_locations.sql
begin;
-- A post's location comes from its map pin. Posters pin a point inside the campus;
-- the server names it from known campus places, so the name cannot contradict
-- the pin. An optional detail (floor, room) is kept separately and cannot
-- rename the location. Older posts keep their typed location until edited.

-- Named campus areas from OpenStreetMap (ODbL, © OpenStreetMap contributors),
-- fetched 2026-12-10. Footprints are in metres east and north of 14.2 N, 120.882 E,
-- so distances can be measured directly.
create table private.campus_places (
  osm_id bigint primary key,
  name text not null check (char_length(name) between 1 and 120),
  kind text not null,
  footprint polygon not null
);
revoke all on private.campus_places from public, anon, authenticated;
alter table private.campus_places enable row level security;

insert into private.campus_places(osm_id, name, kind, footprint) values
  (1089388258, 'Cavite State University International Convention Center', 'building', '((-44.4,214.7),(-34.2,167.5),(-22.1,170.1),(-20.4,162.0),(-3.9,165.5),(-5.6,173.6),(5.8,176.0),(-4.3,223.2))'),
  (1201091425, 'College of Veterinary Medicine and Biomedical Sciences', 'building', '((-54.6,344.7),(-74.2,337.4),(-62.0,304.8),(-42.3,312.1))'),
  (1201091426, 'College of Veterinary Medicine and Biomedical Sciences', 'building', '((-32.5,306.6),(-23.9,282.1),(-31.8,278.6),(-44.0,283.2),(-55.2,299.9))'),
  (1317394562, 'New CCJ Building', 'building', '((-238.4,-190.4),(-252.1,-195.0),(-234.3,-247.5),(-220.5,-242.9))'),
  (1317394563, 'Science, Technology and Applied Research Building', 'building', '((-260.5,40.1),(-270.9,37.4),(-258.9,-9.0),(-248.5,-6.3))'),
  (1317394564, 'CEMDS New Building', 'building', '((135.3,-64.6),(121.3,-70.6),(145.1,-124.6),(159.0,-118.6))'),
  (1317394565, 'CEMDS Building', 'building', '((117.7,-72.8),(122.6,-84.0),(109.7,-89.6),(120.1,-113.1),(133.8,-107.2),(138.8,-118.6),(114.1,-129.4),(93.7,-83.3))'),
  (1317394566, 'Physical Science Building', 'building', '((-52.2,33.4),(-39.0,0.4),(-24.6,6.1),(-33.0,27.3),(-8.5,36.8),(-13.3,48.9))'),
  (1317394567, 'OGS Building', 'building', '((-43.0,-70.1),(-48.1,-72.5),(-48.0,-75.0),(-50.5,-77.1),(-41.8,-95.0),(-33.2,-90.2))'),
  (1317396744, 'College of Engineering and Information Technology', 'building', '((-126.8,-45.4),(-168.0,-54.4),(-165.5,-64.4),(-124.1,-55.5))'),
  (1317396745, 'Animal Science Building', 'building', '((3.0,342.5),(-15.6,335.3),(-0.4,296.4),(18.2,303.5))'),
  (1328774505, 'Biological Science Building', 'building', '((-13.3,48.9),(19.7,62.0),(36.2,21.3),(22.7,15.9),(11.2,44.6),(-8.5,36.8))'),
  (1370764929, 'CvSU Plaza', 'park', '((-146.5,-427.2),(-85.2,-415.2),(-82.6,-404.6),(-64.0,-400.6),(-58.5,-427.6),(-55.2,-445.8),(-51.1,-475.4),(-67.7,-474.7),(-73.5,-465.7),(-123.5,-465.4),(-141.6,-454.4))'),
  (1370764933, 'Indang Tennis Club', 'pitch', '((-217.4,-360.3),(-195.5,-355.9),(-188.4,-391.0),(-210.3,-395.4))'),
  (1370784417, 'CvSU Agri-Eco Tourism Park', 'building', '((109.2,88.6),(125.2,93.0),(128.7,80.5),(112.7,76.1))'),
  (1370784420, 'Faculty Village', 'residential', '((-447.8,51.3),(-300.1,77.9),(-292.0,49.5),(-254.6,-83.1),(-407.1,-116.8))'),
  (156572968, 'University Mall', 'building', '((3.1,-450.3),(3.8,-451.6),(4.9,-452.5),(6.6,-453.2),(8.4,-453.4),(10.4,-453.3),(12.3,-452.9),(13.8,-452.2),(14.9,-451.2),(15.6,-450.0),(16.0,-448.8),(16.0,-447.4),(15.6,-446.0),(30.3,-442.8),(30.6,-443.3),(31.0,-443.7),(31.4,-444.1),(31.9,-444.3),(32.5,-444.5),(33.2,-444.6),(33.9,-444.6),(34.6,-444.5),(34.9,-444.5),(35.2,-444.4),(35.8,-444.3),(36.4,-444.0),(36.9,-443.7),(37.4,-443.4),(37.8,-443.1),(38.1,-442.6),(38.2,-442.3),(38.3,-442.0),(69.1,-436.5),(64.8,-415.6),(35.7,-421.2),(34.6,-420.7),(33.3,-420.4),(31.8,-420.3),(30.4,-420.4),(29.0,-420.8),(27.7,-421.3),(26.5,-422.1),(25.6,-423.1),(12.0,-425.4),(11.7,-424.0),(11.0,-422.7),(9.9,-421.7),(8.6,-421.1),(7.3,-420.7),(5.8,-420.6),(4.1,-420.7),(2.6,-421.1),(1.3,-421.8),(0.1,-422.7),(-0.7,-424.2),(-1.2,-425.8),(-1.4,-427.3),(2.7,-448.6))'),
  (156572980, 'Athletic Field', 'pitch', '((-105.6,-185.5),(-105.4,-191.6),(-83.4,-283.8),(-80.1,-290.4),(-13.1,-273.7),(-13.4,-267.1),(-36.0,-174.3),(-39.1,-168.2))'),
  (156572981, 'Ladies Dormitory', 'building', '((161.2,-404.0),(178.9,-397.0),(165.4,-363.7),(167.4,-362.9),(162.8,-351.4),(125.0,-366.5),(131.6,-382.8),(149.7,-375.6))'),
  (313730416, 'High School Building', 'building', '((-148.8,-257.4),(-145.2,-270.8),(-132.3,-267.3),(-139.8,-239.6),(-178.0,-249.9),(-174.1,-264.2))'),
  (313730417, 'Laboratory High School', 'building', '((-130.9,-272.8),(-123.0,-301.7),(-167.3,-313.7),(-170.2,-303.1),(-164.6,-301.6),(-165.8,-297.1),(-139.5,-289.9),(-143.3,-276.1))'),
  (313730418, 'Quadrangle', 'building', '((-169.2,-179.6),(-168.9,-180.7),(-156.6,-227.0),(-183.6,-234.1),(-196.2,-186.7))'),
  (313730419, 'Administration Building', 'building', '((-121.8,-97.0),(-102.9,-91.6),(-95.1,-122.2),(-103.3,-136.4),(-139.4,-146.6),(-144.0,-128.5),(-118.6,-121.4),(-116.2,-116.5))'),
  (313730420, 'CSPEAR Building', 'building', '((73.2,-275.5),(86.9,-321.0),(50.3,-331.9),(46.9,-320.6),(41.3,-322.2),(33.5,-296.3),(39.9,-294.4),(37.4,-286.2))'),
  (313730545, 'Office of Student Affairs Building', 'building', '((8.9,-228.7),(11.6,-238.6),(18.2,-241.9),(19.7,-250.6),(26.5,-254.9),(29.1,-264.6),(24.9,-270.1),(27.4,-276.3),(50.0,-270.1),(45.8,-250.2),(38.2,-247.0),(36.4,-237.1),(37.7,-235.1),(37.5,-232.1),(34.0,-230.9),(32.5,-225.3),(27.8,-222.4),(10.4,-226.4))'),
  (415190481, 'Men''s Dormitory', 'building', '((48.4,-379.2),(112.2,-366.6),(115.2,-381.6),(51.4,-394.2))'),
  (415190518, 'CAFENR Building', 'building', '((42.1,-81.0),(57.9,-73.2),(79.7,-116.6),(63.9,-124.4))'),
  (419397190, 'Engineering Shops 1', 'building', '((-172.5,37.5),(-158.5,40.7),(-155.5,28.0),(-169.6,24.8))'),
  (419397191, 'Old CCJ Building', 'building', '((-215.9,-293.7),(-201.4,-351.7),(-212.9,-354.5),(-215.7,-343.3),(-225.6,-345.7),(-229.8,-328.8),(-236.9,-330.5),(-238.9,-322.9),(-231.8,-321.1),(-237.3,-299.0))'),
  (419397206, 'Old CEMDS Building', 'building', '((-92.2,21.3),(-79.7,25.2),(-62.2,-30.3),(-74.7,-34.2))'),
  (419397211, 'CED Building', 'building', '((-193.0,-109.8),(-174.4,-105.3),(-166.8,-136.2),(-179.5,-139.3),(-184.0,-121.0),(-189.9,-122.4))'),
  (419397212, 'CvSU Infirmary', 'building', '((-232.4,-263.3),(-212.3,-258.5),(-207.9,-277.0),(-228.0,-281.8))'),
  (419397215, 'Engineering Shops 3', 'building', '((-165.3,6.1),(-151.3,9.4),(-148.3,-3.4),(-162.4,-6.6))'),
  (419397222, 'Engineering Shops 4', 'building', '((-161.3,-9.5),(-147.3,-6.3),(-144.3,-19.0),(-158.3,-22.3))'),
  (419397223, 'International House 2', 'building', '((-61.0,-403.8),(3.0,-390.3),(4.7,-405.9),(-56.8,-417.8))'),
  (419397225, 'College of Arts and Sciences Building', 'building', '((-35.2,-8.4),(19.9,13.0),(26.0,-2.3),(-1.4,-12.9),(-29.2,-23.7))'),
  (419397229, 'University Chapel', 'building', '((-267.8,-145.6),(-257.9,-152.6),(-255.6,-161.7),(-263.1,-173.0),(-267.7,-169.2),(-270.5,-173.1),(-282.4,-164.3),(-279.9,-160.7),(-282.2,-159.1),(-276.0,-149.9),(-272.9,-152.0))'),
  (419397233, 'CvSU Child Development Center', 'building', '((-191.9,-42.7),(-180.6,-86.3),(-192.1,-89.3),(-200.8,-55.9),(-230.1,-62.3),(-220.2,-94.4),(-233.5,-97.9),(-246.6,-55.2))'),
  (419397234, 'Material Testing Laboratory', 'building', '((-108.2,30.2),(-96.3,33.7),(-75.7,-35.3),(-87.7,-38.9))'),
  (419397243, 'Engineering Shops 2', 'building', '((-168.9,21.9),(-154.9,25.1),(-151.9,12.4),(-165.9,9.2))'),
  (419397247, 'University Library', 'building', '((3.9,-67.9),(39.0,-52.9),(43.8,-64.0),(49.3,-61.7),(54.6,-73.9),(14.0,-91.2))'),
  (419397253, 'University Canteen', 'building', '((-286.5,-139.9),(-293.5,-107.0),(-267.6,-101.6),(-260.6,-134.4))'),
  (419397255, 'Engineering Building', 'building', '((-186.4,35.0),(-173.5,38.0),(-159.9,-21.0),(-172.8,-23.9))'),
  (419397274, 'Engineering Science Building', 'building', '((-246.3,36.8),(-220.8,42.9),(-217.9,31.0),(-225.3,29.2),(-218.7,2.3),(-236.9,-2.0))'),
  (432524575, 'Santiago M. Rolle Hall', 'building', '((-57.1,154.4),(-35.4,159.0),(-27.6,122.6),(-49.3,118.0))'),
  (432524605, 'Coffee Processing Center', 'building', '((-95.9,129.0),(-60.7,136.2),(-57.5,120.7),(-73.0,117.5),(-68.0,93.7),(-87.8,89.7))'),
  (432524606, 'Physical Plant Services', 'building', '((-213.4,99.1),(-176.8,106.4),(-167.4,67.2),(-160.7,68.5),(-158.2,59.5),(-201.2,50.5))'),
  (672305384, 'College of Nursing Building', 'building', '((-57.6,54.1),(13.3,81.1),(20.0,63.7),(-50.9,36.6))'),
  (672310089, 'Research Center', 'building', '((75.2,-30.9),(88.0,-27.0),(96.4,-54.3),(120.1,-47.0),(123.8,-58.7),(87.3,-69.9))'),
  (672310194, 'International House 1', 'building', '((75.9,-20.0),(87.1,-16.3),(88.1,-19.3),(122.1,-8.1),(117.6,5.3),(95.6,-1.9),(89.6,16.2),(112.4,23.6),(108.0,37.1),(62.4,22.1),(67.0,8.4),(77.1,11.7),(83.1,-6.3),(72.5,-9.8))'),
  (672353648, 'Hostel Tropicana', 'building', '((90.8,78.3),(95.2,65.3),(59.8,53.7),(55.4,66.8),(53.6,72.3),(48.1,70.6),(44.2,82.4),(91.3,97.8),(92.4,94.5),(95.2,86.2),(88.9,84.2))');

create function private.campus_xy(p_latitude double precision, p_longitude double precision) returns point
language sql immutable set search_path = '' as $$
  select pg_catalog.point((p_longitude - 120.882) * 107918.656, (p_latitude - 14.2) * 110574.0);
$$;
revoke all on function private.campus_xy(double precision, double precision) from public, anon, authenticated;

-- The place containing the pin, else the nearest place within 40 m, else the campus.
create function private.campus_location_label(p_latitude double precision, p_longitude double precision) returns text
language plpgsql stable security definer set search_path = '' as $$
declare v_point point := private.campus_xy(p_latitude, p_longitude); v_name text;
begin
  select cp.name into v_name from private.campus_places cp where cp.footprint OPERATOR(pg_catalog.@>) v_point order by cp.osm_id limit 1;
  if v_name is not null then return v_name; end if;
  select 'Near ' || cp.name into v_name from private.campus_places cp
    where (cp.footprint OPERATOR(pg_catalog.<->) v_point) <= 40
    order by cp.footprint OPERATOR(pg_catalog.<->) v_point, cp.osm_id limit 1;
  return coalesce(v_name, 'CvSU Indang campus');
end; $$;
revoke all on function private.campus_location_label(double precision, double precision) from public, anon;
grant execute on function private.campus_location_label(double precision, double precision) to authenticated;

-- Lets the map show the name a pin will get before posting.
create function public.describe_campus_location(p_latitude double precision, p_longitude double precision) returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if p_latitude is null or p_longitude is null or not private.is_cvsu_campus_location(p_latitude, p_longitude) then raise exception 'LOCATION_OUTSIDE_CAMPUS'; end if;
  return private.campus_location_label(p_latitude, p_longitude);
end; $$;
revoke all on function public.describe_campus_location(double precision, double precision) from public, anon;
grant execute on function public.describe_campus_location(double precision, double precision) to authenticated;

alter table public.posts add column location_detail text
  check (location_detail is null or char_length(location_detail) between 1 and 120);
grant select (location_detail), insert (location_detail), update (location_detail) on public.posts to authenticated;

-- Runs as the caller so that client writes (role authenticated) can be told apart
-- from administrator, seed and maintenance writes.
create function private.set_post_location() returns trigger language plpgsql set search_path = '' as $$
begin
  new.location_detail := nullif(trim(new.location_detail), '');
  if new.latitude is not null and new.longitude is not null then
    -- Name new posts, moved pins and poster edits; system updates such as status
    -- changes or hiding keep an older post's existing name.
    if tg_op = 'INSERT' or current_user = 'authenticated'
       or (new.latitude, new.longitude) is distinct from (old.latitude, old.longitude) then
      new.location := private.campus_location_label(new.latitude, new.longitude);
    end if;
    return new;
  end if;
  if current_user = 'authenticated' then
    if tg_op = 'INSERT' or old.latitude is not null then raise exception 'LOCATION_PIN_REQUIRED'; end if;
    -- An older post without a pin must be pinned when its details are edited.
    if (new.type, new.item, new.location, new.description, new.location_detail, new.image_path, new.image_paths)
       is distinct from (old.type, old.item, old.location, old.description, old.location_detail, old.image_path, old.image_paths) then
      raise exception 'LOCATION_PIN_REQUIRED';
    end if;
  end if;
  return new;
end; $$;
revoke all on function private.set_post_location() from public, anon, authenticated;
create trigger set_post_location before insert or update on public.posts
  for each row execute function private.set_post_location();
commit;
-- END MIGRATION 20261243000000_pinned_post_locations.sql
