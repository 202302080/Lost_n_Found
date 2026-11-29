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

commit;
