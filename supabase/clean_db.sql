-- DESTRUCTIVE: clears all application data and non-admin user accounts.
-- Preserves active administrator accounts (private.admin_users where revoked_at is null)
-- along with their auth.users, auth.identities, public.profiles, and private.profile_contact rows.
-- Does not delete Storage buckets or stored files; empty buckets via the Storage dashboard/API if needed.
-- Do not run this automatically or as a migration.

begin;

create temp table if not exists preserved_admin_ids (
  id uuid primary key
) on commit drop;

insert into preserved_admin_ids (id)
select distinct user_id
from private.admin_users
where revoked_at is null
on conflict (id) do nothing;

-- Notifications, push devices, and bug reports
delete from public.notifications;
delete from public.push_devices;
delete from private.bug_reports;

-- Moderation, audit, and account restriction records
delete from private.moderation_evidence;
delete from private.moderation_comments;
delete from private.admin_audit_log;
delete from private.moderation_cases;
delete from private.account_restrictions;

-- Safety rate limits, appeals, and handover records
delete from private.safety_rate_events;
delete from private.handover_appeals;
delete from private.claim_message_rate_events;
delete from private.handover_codes;
delete from private.handover_attempts;
delete from private.handover_issuance;
delete from private.requester_claim_contact;
delete from private.chat_report_replies;

-- Reports, blocks, messages, claims, and posts
delete from public.chat_reports;
delete from public.post_reports;
delete from public.user_blocks;
delete from public.claim_messages;
delete from public.claim_reopen_requests;
delete from public.post_claims;
delete from public.posts;

-- Non-admin accounts and profiles (active admin accounts are preserved)
delete from private.admin_users
where user_id not in (select id from preserved_admin_ids);

delete from private.profile_contact
where user_id not in (select id from preserved_admin_ids);

delete from public.profiles
where id not in (select id from preserved_admin_ids);

delete from auth.identities
where user_id not in (select id from preserved_admin_ids);

delete from auth.users
where id not in (select id from preserved_admin_ids);

commit;
