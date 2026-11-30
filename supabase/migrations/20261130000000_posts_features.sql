begin;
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
commit;
