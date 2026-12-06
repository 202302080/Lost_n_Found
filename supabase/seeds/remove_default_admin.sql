begin;

-- Default administrator cleanup for final deployment.
--
-- Option A (safe): revoke administrative access but keep the account.
-- Use this if you want an audit trail or the account still has content.
update private.admin_users
set revoked_at = now(), revoked_by = null
where user_id = (
  select id from auth.users
  where lower(email) = lower('admin@cvsu.edu.ph')
  order by created_at
  limit 1
);

-- Option B (destructive): delete the seeded account entirely.
-- This cascades to its profile, posts, requests, comments and admin grant.
-- Uncomment only after confirming the account owns nothing you need.
--
-- delete from auth.identities
-- where user_id = (
--   select id from auth.users
--   where lower(email) = lower('admin@cvsu.edu.ph')
--   order by created_at
--   limit 1
-- );
--
-- delete from auth.users
-- where id = (
--   select id from auth.users
--   where lower(email) = lower('admin@cvsu.edu.ph')
--   order by created_at
--   limit 1
-- );

commit;
