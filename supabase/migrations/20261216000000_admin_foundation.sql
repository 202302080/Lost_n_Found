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
