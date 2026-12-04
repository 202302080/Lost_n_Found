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
