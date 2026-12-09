# Administrator moderation

## Roles and bootstrap

The app has two actors: regular users and **administrators**. There is no moderator role. Administrator access is read from `private.admin_users` by `private.is_admin()`, which also requires a confirmed `@cvsu.edu.ph` email and an account that is not suspended. Administrators can grant or revoke the role from the Users screens, subject to the last-administrator and self-revocation protections. The public `get_my_admin_status()` RPC is exposed only so the app can decide whether to show administrator entry points; every administrative RPC checks the role again.

## Default development administrator

A brand-new database seeds one bootstrap administrator. The seed is skipped when an active administrator already exists and when any account has already been created, so it never runs on an established project:

- email `admin@cvsu.edu.ph`
- password `founditadmin123`

Sign in with that email; the app has no separate username field. Change the password immediately after the first sign-in. The credentials are committed to the repository, so do not leave this account on the default password in any shared or production project. The seed only runs on a brand-new database, where it sets the default account's password. Remove the account or replace it before deployment.

For a fresh rebuild without it, run `set app.seed_default_admin = 'off';` before `schema.sql`. To remove an existing default account, run `seeds/remove_default_admin.sql`; it revokes access by default and includes a commented-out destructive delete.

To add a real administrator instead, use the SQL snippets below. To disable the default account, change its password and then revoke or remove the seeded row.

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

## Main navigation

Members and administrators both have five tabs, but the tab bar and each screen change by role. Members create posts from a floating plus button at the bottom right, just above the tab bar, which opens `/create-post`; administrators use the raised Actions tab instead and reach their own conversations from Actions → My messages. The role comes from the shared `AdminStatusProvider`, so `get_my_admin_status()` runs once per dashboard session instead of once per screen; the dashboard layout waits for the first result so administrators do not see the member tabs flash. Only the role-aware labels and content change, so notification deep links and existing routes keep working.

| Position | Member | Administrator |
|---|---|---|
| 1 | Home (feed) | **Overview** (dashboard) |
| 2 | Requests (claims) | **Moderation** (case queue) |
| 3 | Messages (conversations) | **Actions** (raised bolt) |
| 4 | Alerts (notifications) | **Alerts** |
| 5 | Profile | **Admin** (profile) |
| Floating | Create post (plus, bottom right) | — |

The Actions tab is an administrator-only hub for the dashboard, moderation queue, item and request directories, Users directory, audit log, member tools (`/create-post`, `/all-posts`, `/my-posts`, `/my-requests`, `/my-reports`) and the remaining later-phase modules. Members never see the Actions tab and are redirected to Home if they open the route directly. Alerts keep the normal inbox and deep links, with All/Moderation/Requests filters. The Admin tab keeps the member account, security, preference, help and logout sections below the administrator-first entries. `AdminDashboard` and `ModerationQueue` are shared components with `full` and `tab` modes, so `/admin`, `/admin/moderation` and `/admin/case/[id]` remain valid deep-link targets.

## What administrators can do

The Overview tab and `/admin` open the administrator dashboard. It summarizes the app and links to the moderation queue, the item and request directories, the Users module and the audit log. The moderation queue combines:

- post reports (`post_reports`),
- response and message reports (`chat_reports`),
- handover review requests (`private.handover_appeals`).

## Dashboard and overview

`app/(dashboard)/admin/index.jsx` is the administrator landing screen; the queue moved to `app/(dashboard)/admin/moderation.jsx`. The dashboard reads one administrator-only RPC, `public.admin_dashboard_overview(p_days integer default 30)`, which accepts 7, 30 or 90 days (the RPC allows 1–365). Totals are computed from the live tables, not cached counters, so the dashboard cannot drift from the queue or the feeds:

- **Registered users** – all rows in `profiles`; the hint shows accounts created inside the selected range.
- **Lost and found reports** – `posts` by `type`, with still-active counts.
- **Recovered items** – posts with `status = 'returned'`.
- **Pending reports** – moderation cases in `submitted` or `in_review`; pending and in-review are reported separately.
- **Pending claims** – `post_claims.status = 'pending'`.
- **Approved claims** – `accepted` plus `completed`; rejected claims use `rejected`. Cancelled, accepted and completed counts are also returned.
- **Recovery rate** – returned posts ÷ all posts, plus lost-only and found-only rates.
- **Trend** – one point per day for posts, lost, found, requests, reports, returns and new users, so the chart has no gaps.
- **Recent reports** – the five newest cases with the same fields as the queue.
- **Recent activity** – administrator audit entries merged with new accounts, item reports and requests, newest first.
- **Breakdown** – posts by type and status, claims by status, and cases by status.

The screen selects 7/30/90 days, renders simple `react-native-svg` line charts and bars, opens recent cases, and shows Users, Items, Requests and the audit log plus the later-phase tools (notifications, reports, security) as cards; only the later-phase tools are disabled "Soon" cards. Tab mode keeps the greeting, range selector, key stats, pending-work callout, recovery, trend, recent reports and recent activity, and leaves the full breakdown and tool cards to `/admin`. The range affects trends and new-account counts; current totals always use the full tables. The dashboard only reads through the RPC, so non-administrators receive `Admin access required.` even if they reach the route.

## Users and roles

`/admin/users` searches accounts by name or email and filters by administrators, restricted, suspended, and unverified. Results are paged 25 at a time and show verification, role, and restriction badges. Search and filter changes reload from the first page; the total always comes from the filtered result set.

`/admin/users/[id]` shows the profile, account email, CVSU verification, counts, administrator grant details, restriction history, recent posts and reports, active sessions, and account-related audit entries. Administrators can grant or revoke the role, restrict the account, and lift an active restriction. Grants and revocations use a confirmation dialog; restrictions and lifts reuse the reason sheet. Limited restrictions can include an optional end date and time. Restrictions, recent posts/reports, and audit history are truncated to a short list (3 entries, 5 for audit) with a "Show all" toggle so long histories stay manageable.

Role changes are enforced in the database:

- only an active administrator can call the account RPCs;
- a grant requires a confirmed `@cvsu.edu.ph` email and a non-suspended account;
- an administrator cannot revoke their own access, which also prevents removing the last active administrator;
- revocation is read on every RPC, so a stale client loses access immediately;
- `admin_granted` and `admin_revoked` actions are written to `private.admin_audit_log`.

Hidden posts in the recent-posts list are not linked, because hidden content is visible only to its owner and existing request participants. Review it through the related moderation case.

Cases are stored in `private.moderation_cases`. The queue can filter by status and source. A case can be moved through `submitted`, `in_review` and `resolved`, given a priority, and resolved with an outcome. Updates use a version check: a stale screen receives `CASE_CONFLICT` and must reload instead of overwriting another administrator's work.

The case screen supports internal notes, reporter-visible replies, viewing contact details, hiding and restoring reported content, and related cases. Reporter-visible replies appear in Profile → My reports and create an in-app notification. Internal notes are never exposed to reporters. The reporter and reported account names link to their account detail screens. Private chat stays private: a chat case shows only the specific reported message snapshot; reports of an opening response show report metadata but no response text. Administrators have no read path to other conversation messages. Restrictions and the case audit log are handled on the account detail and audit screens instead of the case view.

Contact details load automatically (no reveal button) and show the saved profile contact number and Messenger for the reporter and the reported account, falling back to the contact supplied with the post or request when a profile contact is missing. Each case load writes `case_contact_viewed` to the audit log.

Reported content hiding works as follows:

- a reported post is marked hidden and removed from normal reads; its owner and existing request participants can still see it;
- a reported message is marked hidden and removed from normal conversation reads;
- a reported initial response is replaced with `[Content hidden by an administrator]`.

The original post/message/response is copied to `private.moderation_evidence` before hiding and restored from that evidence. Restoration is an explicit administrator action with a reason.

The content owner receives a generic in-app notification when their post, message or response is hidden (`content_hidden`) and again when it is restored (`content_restored`). The notification routes to My posts or My requests; the administrator's reason stays in the internal audit log and is not shown to the owner. Existing hidden content is not backfilled with notifications.

Account restrictions use `private.account_restrictions`:

- `warning` is recorded for administrators but does not limit the account; the member receives a generic `account_warned` notice;
- `limited` blocks new requests, messages, reports and handover review requests;
- `suspended` also hides normal reads and blocks all app writes.

Existing content is not deleted by a restriction. Restrictions can be lifted with a reason. Restriction and contact-detail access are audited.

Warnings create a generic `account_warned` notification but do not change the restriction level. Limited and suspended restrictions create a generic `account_restricted` notification; lifting either kind creates `account_restriction_lifted`. The administrator reason remains in the audit log, not the notification. Limited restrictions may carry an optional end date and time, which is shown in the restriction history and on the member's profile. Suspended accounts can still read and mark read their own notifications and load their own profile so they can see these notices; all other community reads remain blocked. The app also routes a suspended member to a profile-only view: other tabs and deep links redirect back to the profile until the restriction is lifted or expires.

## Items and requests

`/admin/items` searches every item, including hidden posts, by item text, description or owner name/email. It filters by type, active/returned/hidden/reported state and creation window, and pages 25 at a time with a stable total. Results show type, status, hidden state, report count, owner, date and request count.

`/admin/items/[id]` groups the item content, photos, related reports and cases, request summaries, owner/contact details and recent audit into compact sections. Long descriptions collapse after four lines, long request lists show the first four, and the full audit stays behind its own link. Contact details are not part of the normal payload; “Show contact details” calls a separate RPC that writes `item_contact_viewed` to the audit log. Administrators hide or restore the item from a safe-area-aware fixed footer, with a reason. Hidden items stay visible to their owner and existing request participants.

`/admin/requests` searches requests by item or participant name/email and filters by status, hidden opening response, reported state and creation window. `/admin/requests/[id]` shows a compact summary, related cases, the opening response hide/restore state, tappable participant rows, condensed handover state and recent audit. The hide/restore response action sits in the same fixed footer pattern as the item screen.

Request detail never exposes private request text. Administrators see only the message count and last activity; the reported message, when a case exists for it, remains available through the linked moderation case. The opening response text and hidden-original evidence are never returned to admin clients. Hiding and restoring still work from the case or request screen: the original is kept in `private.moderation_evidence`, but administrators cannot read it.

Standalone item and opening-response hide actions copy a snapshot to `private.moderation_evidence` with `case_id = null`, write the audit entry and rely on the existing notification triggers. Restore matches the protected content rather than only the original case, so the report case screen and the item/request screens can each restore content hidden by the other. Both actions keep the administrator reason internal.

## Audit log

`/admin/audit` is the read-only administrator audit browser backed by `private.admin_audit_log`. Entries are ordered newest first and paged 25 at a time with a stable total; the app has no update or delete path for audit rows.

The browser filters by free text (actor name/email, action, target type, entity or case IDs, or recorded detail), action, target type, date range (all/7/30/90 days), actor (“Only my actions”) and a single case or record. Action and target-type chips merge built-in labels with `admin_get_audit_filter_options()`, so newly audited actions appear without an app release. Stored entity types (`moderation_case`, `post`, `claim`, `profile`) map to display labels and routes; legacy aliases remain readable and history is never rewritten.

Each row shows the action, target type, actor and timestamp with the recorded reason or status transition. “Details” reveals the full metadata, including evidence, restriction and comment IDs. “Open record” goes to the related case, item, request or account when one exists. The case, item, request and account screens deep-link into the browser with `case=`, `entity_type=` and `entity_id=` so administrators can jump from a compact history to the full filtered log.

The log records privileged writes and explicit contact reveals (`case_contact_viewed`, `item_contact_viewed`). Routine reads, searches and dashboard loads are not audited. The browser never exposes claim message bodies; the only contact value it can show is one already stored in an audit entry, such as the email recorded with a role grant. CSV export belongs to the reports module and is not part of this screen.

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
- `admin_search_users(p_query, p_filter, p_offset, p_limit)`
- `admin_get_user(p_user_id)`
- `admin_grant_role(p_user_id)`
- `admin_revoke_role(p_user_id)`
- `admin_list_items(p_query, p_type, p_status, p_hidden, p_reported, p_from, p_offset, p_limit)`
- `admin_get_item(p_post_id)`
- `admin_get_item_contact(p_post_id)`
- `admin_hide_item(p_post_id, p_reason)`
- `admin_restore_item(p_post_id, p_reason)`
- `admin_list_claims(p_query, p_status, p_hidden, p_reported, p_from, p_offset, p_limit)`
- `admin_get_claim(p_claim_id)`
- `admin_hide_claim_response(p_claim_id, p_reason)`
- `admin_restore_claim_response(p_claim_id, p_reason)`
- `admin_list_audit_log(p_search, p_action, p_entity_type, p_actor_id, p_case_id, p_entity_id, p_days, p_limit, p_offset)`
- `admin_get_audit_filter_options()`
- `get_my_account_status()`
- `list_my_reports(p_offset)`

Legacy chat-report statuses and handover-appeal statuses stay in step with the case. The old `list_my_chat_reports` and `list_my_handover_reviews` RPCs remain for compatibility, but the app now uses `list_my_reports`.

## Known limits

The queue is shared by all administrators; there is no assignment, claim or conflict warning beyond the version check. Notification delivery is in-app only. There is no scheduled cleanup, retention automation, emergency escalation channel or guaranteed response time. Hiding content is reversible, but deleting the underlying post, request or account can still remove related case rows through cascades. Administrator grants have no expiry or review date yet, and the Users module cannot reset passwords. Define retention, staffing, escalation and appeal policies before treating this as a production moderation service.

## Verification

Run:

```bash
npm run validate:schema
npm run test:safety
npm run test:admin
npm run test:admin-dashboard
npm run test:admin-users
npm run test:admin-items
npm run test:admin-audit
```

`test:admin` uses an isolated in-memory database and checks administrator gating, queue creation, conflict handling, outcomes, notes and replies, content hiding/restoration and owner notifications, contact audit, restrictions, restriction notifications, suspended notification reads, account status, reporter history, notifications, suspension behavior and legacy status sync. `test:admin-dashboard` checks dashboard totals, recovery rates, range boundaries, daily trend points, recent-report ordering, mixed activity and non-administrator rejection. `test:admin-users` checks account search, filters, paging, detail, grants, revocations, self-protection, restrictions, sessions, audit, and non-administrator rejection. `test:admin-items` checks item and request search, filters, paging, detail privacy, contact audit, evidence and owner notifications, and cross-screen restoration between the case and item/request screens. `test:admin-audit` checks audit access, action/entity/actor/case/record filters, search, date ranges, paging, validation, derived filter options and replacement of the earlier RPC overload. None replaces testing with real Supabase Auth, Storage, Realtime and multiple devices. Before release, test with separate poster, requester, outsider, administrator, suspended and unauthenticated accounts, including concurrent case edits and role revocation while signed in.

## Post report categories

Post reports require a category in the app: fraud, harassment, inappropriate content, spam, or other. The moderation queue can filter both post and response reports by category; case details and My reports show the category. Existing post reports and older clients use `unspecified`. Apply `20261225000000_post_report_categories.sql` before using the updated app.

## Session controls

Account owners can sign out one other session or all other sessions from Profile ? Active sessions. Administrators can sign out a session or all sessions on another account from its user detail screen, with a required audit reason. Apply `20261226000000_session_revocation.sql` first. Session records are removed from Supabase Auth; already-issued access tokens remain usable until expiry, and revocation does not stop a new login. Test with real Supabase Auth and two devices; the isolated tests use Auth table stubs. Session user agents and update times are limited and do not reliably identify a device or indicate current online activity.
