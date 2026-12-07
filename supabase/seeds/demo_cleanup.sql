begin;

-- Removes only the demo dataset created by demo.sql.
-- Real accounts, the default administrator and their content are untouched.
-- Safe to run more than once.

create temp table if not exists demo_user_ids (
  id uuid primary key
) on commit drop;

insert into demo_user_ids (id)
values
  ('d0000000-0000-4000-8000-000000000001'),
  ('d0000000-0000-4000-8000-000000000002'),
  ('d0000000-0000-4000-8000-000000000003'),
  ('d0000000-0000-4000-8000-000000000004'),
  ('d0000000-0000-4000-8000-000000000005'),
  ('d0000000-0000-4000-8000-000000000006'),
  ('d0000000-0000-4000-8000-000000000007'),
  ('d0000000-0000-4000-8000-000000000008')
on conflict (id) do nothing;

-- Cases can outlive their source row when a profile is deleted. Remove the
-- demo-related moderation records first so nothing is left behind.
delete from public.notifications
where case_id in (
  select id from private.moderation_cases
  where reporter_id in (select id from demo_user_ids)
     or reported_user_id in (select id from demo_user_ids)
);

delete from private.admin_audit_log
where case_id in (
  select id from private.moderation_cases
  where reporter_id in (select id from demo_user_ids)
     or reported_user_id in (select id from demo_user_ids)
)
   or entity_id in (select id from demo_user_ids)
   or detail ->> 'demo' = 'true';

delete from private.moderation_evidence
where case_id in (
  select id from private.moderation_cases
  where reporter_id in (select id from demo_user_ids)
     or reported_user_id in (select id from demo_user_ids)
);

delete from private.moderation_cases
where reporter_id in (select id from demo_user_ids)
   or reported_user_id in (select id from demo_user_ids);

-- Deleting the Auth users cascades profiles, posts, requests, messages,
-- reports, appeals and their notifications.
delete from auth.identities
where user_id in (select id from demo_user_ids);

delete from auth.users
where id in (select id from demo_user_ids);

commit;
