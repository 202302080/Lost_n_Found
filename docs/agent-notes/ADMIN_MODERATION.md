# Administrator moderation

## Roles and bootstrap

The app has two actors: regular users and **administrators**. There is no moderator role and no in-app role management. Administrator access is read from `private.admin_users` by `private.is_admin()`, which also requires a confirmed `@cvsu.edu.ph` email and an account that is not suspended. The public `get_my_admin_status()` RPC is exposed only so the app can decide whether to show the Moderation entry point; every administrative RPC checks the role again.

Seed or revoke administrators in the Supabase SQL Editor. Replace the email before running:

```sql
-- Grant administrator access to an existing confirmed CVSU account.
insert into private.admin_users (user_id, granted_by)
select id, null
from auth.users
where lower(email) = lower('admin@cvsu.edu.ph')
on conflict (user_id) do update
set revoked_at = null, revoked_by = null, granted_at = now();

-- Revoke administrator access without deleting the account.
update private.admin_users
set revoked_at = now(), revoked_by = null
where user_id = (select id from auth.users where lower(email) = lower('admin@cvsu.edu.ph'));
```

The account must sign in again or reopen the app after a role change for the profile entry to update. The RPC remains authoritative even if the app shows a stale entry.

## What administrators can do

Profile → Administration → Moderation opens a queue that combines:

- post reports (`post_reports`),
- response and message reports (`chat_reports`),
- handover review requests (`private.handover_appeals`).

Cases are stored in `private.moderation_cases`. The queue can filter by status and source. A case can be moved through `submitted`, `in_review` and `resolved`, given a priority, and resolved with an outcome. Updates use a version check: a stale screen receives `CASE_CONFLICT` and must reload instead of overwriting another administrator's work.

The case screen supports internal notes, reporter-visible replies, viewing contact details, hiding and restoring reported content, restricting the reported account, related cases, and a compact audit view. Reporter-visible replies appear in Profile → My reports and create an in-app notification. Internal notes and the audit log are never exposed to reporters.

Reported content hiding works as follows:

- a reported post is marked hidden and removed from normal reads; its owner and existing request participants can still see it;
- a reported message is marked hidden and removed from normal conversation reads;
- a reported initial response is replaced with `[Content hidden by an administrator]`.

The original post/message/response is copied to `private.moderation_evidence` before hiding and restored from that evidence. Restoration is an explicit administrator action with a reason.

Account restrictions use `private.account_restrictions`:

- `warning` is recorded for administrators but does not limit the account;
- `limited` blocks new requests, messages, reports and handover review requests;
- `suspended` also hides normal reads and blocks all app writes.

Existing content is not deleted by a restriction. Restrictions can be lifted with a reason. Restriction and contact-detail access are audited.

## Database access

Administrative tables live in the `private` schema and have no grants to `public`, `anon` or `authenticated`. The app reads and writes only through `security definer` RPCs. The main entry points are:

- `get_my_admin_status()`
- `admin_list_cases(p_status, p_source, p_priority, p_offset, p_limit)`
- `admin_get_case(p_case_id)`
- `admin_get_case_contact(p_case_id)`
- `admin_get_case_audit(p_case_id)`
- `admin_update_case(...)`
- `admin_add_note(...)`
- `admin_reply_reporter(...)`
- `admin_hide_content(...)`
- `admin_restore_content(...)`
- `admin_list_user_restrictions(p_user_id)`
- `admin_restrict_account(...)`
- `admin_lift_restriction(...)`
- `list_my_reports(p_offset)`

Legacy chat-report statuses and handover-appeal statuses stay in step with the case. The old `list_my_chat_reports` and `list_my_handover_reviews` RPCs remain for compatibility, but the app now uses `list_my_reports`.

## Known limits

The queue is shared by all administrators; there is no assignment, claim or conflict warning beyond the version check. Notification delivery is in-app only. There is no scheduled cleanup, retention automation, emergency escalation channel or guaranteed response time. Hiding content is reversible, but deleting the underlying post, request or account can still remove related case rows through cascades. Define retention, staffing, escalation and appeal policies before treating this as a production moderation service.

## Verification

Run:

```bash
npm run validate:schema
npm run test:safety
npm run test:admin
```

`test:admin` uses an isolated in-memory database and checks administrator gating, queue creation, conflict handling, outcomes, notes and replies, content hiding/restoration, contact audit, restrictions, reporter history, notifications, suspension behavior and legacy status sync. It does not replace testing with real Supabase Auth, Storage, Realtime and multiple devices. Before release, test with separate poster, requester, outsider, administrator, suspended and unauthenticated accounts, including concurrent case edits and role revocation while signed in.
