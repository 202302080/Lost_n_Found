# Supabase database setup

This is a fresh database for the Expo app. It does not import MongoDB data or passwords. The old Express/MongoDB implementation has been removed from the app.

## Apply

1. Choose **one** setup method for a fresh Supabase project:
   - **SQL Editor:** copy the entire contents of `schema.sql` into a new query and run it once. It includes the current profile trigger, tables, policies and buckets.
   - **Supabase CLI:** apply the files in `migrations/` in filename order using appropriate project/database access.

   Do not run both methods on the same project: the schema creates objects and is not rerunnable. Running `schema.sql` in the SQL Editor does not add entries to Supabase's migration history; before using CLI migrations on that project, reconcile migration history rather than replaying them. If the initial migration was already applied, do not run `schema.sql`; apply only the remaining migration. The client URL and publishable key in `.env` cannot apply SQL.
2. In **Authentication > Hooks**, enable the **Before User Created** hook and select the Postgres function `public.hook_restrict_signup_to_cvsu`. The SQL function alone does not activate the hook.
3. In the email provider settings, enable **Confirm email**. Do not enable anonymous sign-ins or other auth providers without reviewing the domain and verification rules.
4. Configure a custom SMTP provider before testing with CVSU users who are not project team members. Supabase's default sender is restricted and rate limited. In **Authentication > Email Templates**, paste `templates/confirm-signup.html` into **Confirm signup** and `templates/reset-password.html` into **Reset password**. Save both templates. They use `{{ .Token }}` because the app expects email codes.
5. Test on the hosted project before allowing access: non-CVSU signup is rejected; unverified users cannot sign in; verified CVSU users can read the feed; anonymous and non-CVSU users cannot read it; one user cannot change another's profile, post, or objects. Test email change and password recovery as well.

The hook checks the exact `cvsu.edu.ph` domain, case-insensitively, without allowing subdomains. The database and storage policies independently check the confirmed email in `auth.users` for every request. The hook does not prevent a later email change; a user who changes to another domain loses access. For a better experience the app should restrict email changes, and a trusted server-side restriction should be implemented before enabling that feature. Test this behavior, including pending and confirmed changes, before release.

## Data and permissions

`profiles` is created automatically for each Auth user using signup metadata for display names. Metadata is not used for authorization. `posts` contains both lost and found posts. Only verified CVSU users can read posts, profiles and images; phone and Messenger details are restricted to the post owner after the private-messages migration. Each user can modify only their own profile and posts. Column grants prevent changing ownership and timestamps.

The `avatars` and `post-images` buckets are private. Upload paths must start with the authenticated user's UUID followed by a slash and an unpredictable file name. Store the object path, not a public URL, in `avatar_path` or `image_path`; use authenticated downloads or short-lived signed URLs. The buckets accept JPEG, PNG and WebP up to 5 MiB for avatars and 10 MiB for post images. An image path's prefix must match its row owner; it does not guarantee that the referenced object exists.

Deleting a post, changing a picture, or deleting an account does not automatically delete storage objects. The app or a trusted cleanup job must remove unused files through the Storage API; never delete storage metadata directly with SQL. Upload and row creation are separate operations, so remove an uploaded file if saving the row fails.

The client may use a Supabase publishable key. Never include a secret/service-role key or database password in an Expo bundle, repository, or public environment variable. RLS and Storage policies must remain enabled.

The migration expects a clean project and is deliberately not rerunnable. Review it before running on a project with existing objects. Store any database passwords and administrative credentials securely outside the repository.

## Remove the app tables

`drop_schema.sql` is a manual, destructive teardown script. **Running it permanently deletes every post and profile** and removes the app's Auth trigger, Storage policies and database functions. Back up anything you need first. It does not delete Supabase Auth users, Storage buckets or files, unrelated database objects, or migration history.

Before running it, disable the **Before User Created** Auth hook in the dashboard; the script removes the function that hook calls. Run it deliberately in the SQL Editor, never as an automatic migration. It uses a transaction and avoids `CASCADE`, so unexpected dependencies should stop the teardown instead of deleting other objects.

To rebuild afterward, run `schema.sql` once the app tables and functions have been removed. It preserves existing `avatars` and `post-images` buckets and their files, and stops if their settings differ from the required private configuration. Deleting buckets or files is separate and permanently removes images. Rebuilding does not automatically recreate profiles for Auth users that already exist; plan to backfill profiles or separately remove and recreate test accounts. Re-enable the Auth hook after reinstalling the schema. If migrations were applied through the CLI, reconcile their history before attempting to apply them again.

For local validation, run `npm run validate:schema`. It uses isolated in-memory PostgreSQL with minimal Auth and Storage stubs; it never connects to a Supabase project. It compares the fresh schema with the ordered migrations, tests key request and handover permissions and behavior, and runs teardown and rebuild. Add each new migration to the end of `schema.sql` in a `-- BEGIN MIGRATION filename` / `-- END MIGRATION filename` block, and add teardown for new app-owned objects. The local checks do not replace testing Auth, Storage, Realtime, or the full flow on a Supabase test project.

## Post features

The post-features migration adds active/returned status, optional coordinates, and a private post reports table. Reports can be submitted by verified users about other users' posts; they are not readable from the client. Reporters can follow them in Profile → My reports, and administrators review them in the in-app moderation queue. See [Administrator moderation](#administrator-moderation). Location pins are optional and visible to verified users who can view the post. Maps require an internet connection and use OpenStreetMap; review the tile provider's usage policy before production. On web, pin selection currently requires entering coordinates.

## Requests and handovers

Verified users can submit a private request for someone else's active post. The poster can accept or decline it. Either participant can cancel an open request; both must confirm a handover before the post becomes returned. Only one request can be accepted for a post at a time, and the poster can reopen a returned post. Claim details are visible only to the requester and poster. The app records in-app notifications for request activity; phone alerts require the setup described below. After the private-messages migration, post contact details are restricted to their owner.

State transitions are enforced by the database functions in the post-claims migration. Direct client updates to claim rows or post status are not granted. Apply the migration before deploying the client.

## Campus map boundary

Optional pins must be inside the OpenStreetMap outline for CvSU Don Severino de las Alas Campus, Indang: relation 9349270, version 9 (2025-11-20), https://www.openstreetmap.org/relation/9349270. Map data is copyright OpenStreetMap contributors and available under the Open Database License (https://www.openstreetmap.org/copyright). The outline is a community-maintained approximation, not an official survey. The migration uses a NOT VALID constraint to preserve historical rows, while enforcing the boundary for new and edited posts. Old outside-campus pins must be cleared or moved before their post can be edited. Pins are optional.

## Multiple post photos

Apply `migrations/20261203000000_post_images.sql` to an existing project before using the updated app. It preserves the existing `image_path` cover, backfills it into an ordered array, and permits up to five photos. New installs using `schema.sql` already include this change. Photos remain in the private `post-images` bucket. New uploads are resized to at most 1600 pixels on the longest side; JPEGs are compressed, while PNG output preserves transparency. Existing images are not recompressed. Existing users can still see the first image in older versions of the app. Failed or interrupted uploads can leave unreferenced objects that may require administrative cleanup.


## Private request conversations

For an existing project, apply `migrations/20261204000000_private_claim_messages.sql` after the post images migration and before using the updated client. It restricts direct reads of post contact columns and adds participant-only request messages. Older app versions that query every post column will need updating. The app records in-app notifications for new messages; phone alerts require the setup described below. Test with two verified accounts and a third unrelated account before release.


## Chat safety

Apply `migrations/20261205000000_chat_safety.sql` after the private-messages migration before using the updated client. It masks words from a limited English and Filipino list in new chat messages and initial responses before storage. Existing messages are not changed. Word filters are incomplete and can make mistakes; review the list with the community.

A block prevents either participant from sending new messages or making new requests to the other. Existing conversation and handover actions remain available. Only the blocker can view or remove their own blocks. Reports record the selected message or initial response and the reason; administrators review them in the in-app moderation queue, and reporters receive in-app status and reply notifications. Reports are removed when the associated request is deleted; agree on an appropriate review and retention policy before deployment. Test with separate verified participant and unrelated accounts before release.


## Notifications

Apply `migrations/20261206000000_notifications.sql` after the request and message migrations. The database creates one private in-app notification for the other participant on a new request, status change, handover confirmation, or message. Historical events are not backfilled. Only the recipient can read or mark their notifications as read. Apply `migrations/20261238000000_notifications_realtime.sql` to enable live inbox and badge updates. The app also refreshes the badge when it returns to the foreground and approximately every 30 seconds while active as a fallback.

### Phone notification setup

1. Set up an Expo/EAS project and its project ID, configure an Android application ID and Firebase Cloud Messaging credentials, and configure Apple push credentials for iOS if applicable. Follow Expo's push-notification setup guide. Remote push is not supported in Expo Go on Android.
2. Deploy `functions/send-notification` as a Supabase Edge Function with JWT verification disabled **only for this function**. Set a long, random `PUSH_WEBHOOK_SECRET` as a function secret; never place it in the app, repository, or public environment variables. The function uses the automatically supplied `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`.
3. In Supabase Database Webhooks, configure an **INSERT** webhook on `public.notifications` to call the deployed function. Add the `x-push-secret` header whose value matches the function secret. The function rejects calls without that secret. Keep the secret private and rotate it in both places if exposed.
4. Install a development, preview, or production build, sign in, and enable Phone notifications in Profile > Preferences. The app requests device permission and registers the Expo push token. Disabling notifications or logging out removes the device token.

Phone alerts intentionally contain no names, item details, or message contents; tapping an alert opens the protected in-app inbox. The function marks a webhook event as processing before sending to avoid duplicate sends. This initial version has no automatic retry for failed or interrupted delivery and does not process Expo push receipts; a failed push does not remove the in-app notification. Set up monitoring, a retry strategy, receipt processing, and a retention policy before relying on push delivery in production.
# Account sessions

Apply `migrations/20261207000000_account_sessions.sql` to enable the Active sessions screen. It returns only the signed-in user's session metadata, without IP addresses or tokens. Device names depend on the user agent recorded by Supabase and may be generic. Signing out other sessions revokes their refresh tokens; already issued access tokens remain valid until they expire.

## Message limits and live updates

Apply `migrations/20261240000000_handover_status_and_proof.sql` after the conversation-list migration, together with the updated client. It adds the private `handover-proofs` bucket, requires 1–3 proof photos from the giver when verifying a handover code, and adds the `post_handovers` table used by the Home handover filter. Older app versions cannot verify handovers after it is applied. See [HANDOVER_PROOF.md](../docs/agent-notes/HANDOVER_PROOF.md).

Apply `migrations/20261239000000_conversation_list.sql` after the notifications-realtime migration before releasing the Messages tab. It adds the read-only `list_my_conversations` RPC (caller permissions, no new tables) and a partial index for unread message notifications.

Apply `migrations/20261208000000_message_rate_realtime.sql` after the earlier migrations. See [MESSAGE_RATE_LIMITS.md](../docs/agent-notes/MESSAGE_RATE_LIMITS.md) for limits, Realtime setup, and verification.

## Cancelled request reopening

Apply `migrations/20261209000000_reopen_claims.sql` after the previous migrations before releasing the updated client. A verified participant can ask the other to reopen a cancelled request; the recipient can accept or decline. Acceptance restores the handover to accepted and clears both previous confirmations. The post must still be active, neither participant may have blocked the other, and there must be no other accepted handover or open request by that requester. A participant may request reopening from the same other participant once per rolling 24 hours. Declined and completed requests cannot be reopened. Reopening proposals and notifications are visible only to their participants. Post details exposes only the viewer's own open request ID and a boolean for whether any handover is in progress.

Test with two participants and an unrelated account, including simultaneous acceptance of different requests, duplicate requests, cancelled or returned posts, blocks, declined proposals, cooldowns, reset confirmations, notifications, and retrying after stale screens.

## Secure QR handovers

Apply `migrations/20261210000000_secure_handover.sql` after the preceding migrations and release the updated client at the same time. Older clients cannot confirm handovers after this migration. Accepted handovers with an existing partial confirmation must start confirmation again; completed handovers are unchanged. The migration adds `post_claims` to the Realtime publication when available. Realtime must be enabled for the project; participants can refresh the request screen if disconnected.

For a lost post the poster receives the item; for a found post the requester receives it. The recipient generates a QR token and six-digit code, valid for ten minutes. The giver verifies either one after transferring the item, and the recipient separately confirms receipt. Only then is the post returned. Verification secrets are stored as salted hashes in a private table, and both methods are single use. Five invalid attempts per account within ten minutes block further verification until the window expires, including across requests or code regeneration. Code issuance is limited to one every 30 seconds and five per hour per account. Cancellation clears the code; reopening starts the confirmation process again.

Before release, test on Android and iOS with separate verified poster, requester, and unrelated accounts. For both lost and found posts, test QR scanning and manual entry, denied camera permission, wrong codes and rate limits, expiry, replacement, replay, cancellation, reopening, simultaneous attempts, disconnected/reconnected Realtime, notifications, and the final returned status. Confirm an unrelated account cannot generate, verify, or complete the handover and that calling the old confirmation action cannot bypass verification. The QR and code only record the participants' actions; they cannot prove ownership or physical transfer.

## Contact details on accepted requests

Apply `migrations/20261211000000_accepted_request_contact.sql` after the secure-handover migration. It allows the verified requester to read the poster's phone number and Messenger account only while their request is accepted, the post is active, and neither participant has blocked the other. It does not reveal the requester's contact information. Pending, declined, cancelled, completed, unrelated, and blocked users receive no contact details. Test each case with separate accounts before release, including cancellation and reopening. Once disclosed, information cannot be retracted from someone who already saved it.

Apply `migrations/20261212000000_requester_contact.sql` after that migration before releasing the updated response form. New requests collect the requester's phone and Messenger account in the same transaction as the request; older pending or accepted requests can add them from request details. The poster can read those details only while the request is accepted, the post is active, and neither participant has blocked the other. The private data is not included in claim rows or Realtime events. Test both participants, an unrelated account, blocked accounts, cancellation and reopening, invalid phone numbers, and older requests without contact details. Existing app versions can still create requests without requester details, so those may need the requester to add them later.

Apply `migrations/20261213000000_handover_code_lifetime.sql` after the requester-contact migration. A handover code remains usable for ten minutes and the recipient must wait five minutes after its expiry before generating another for that request. This cooldown survives cancellation and reopening; the existing account-level issuance and verification limits still apply. The server stores only salted hashes. The recipient's device stores the active code and QR token in secure device storage (on the web, only in the current browser tab's session) so the code can be reopened. The server never returns the secret again; if it is lost or a different device is used, the recipient must wait for the cooldown. Codes issued before this app update cannot be recovered from the server. Validate expiry, reopen, cooldown, different-device, cancellation, verification and retry behavior on real devices and a Supabase test project.

## Response and message report foundation

Apply `migrations/20261214000000_report_foundation.sql` after the earlier migrations before releasing categorized reporting and My reports. It stores a category and review status, provides reporter-only history, and reserved a private replies table for a trusted moderation service. The later admin foundation migration builds on it. See [REPORT_MODERATION_HANDOFF.md](../docs/agent-notes/REPORT_MODERATION_HANDOFF.md) for retention limitations and the work remaining.

Apply `migrations/20261215000000_safety_and_appeals.sql` after the report foundation before releasing the updated safety UI. Blocking either participant prevents acceptance and handover-code status, generation, verification and completion; cancellation and a private review request remain available. A block invalidates an unverified handover code. The migration also limits each account to five new posts per rolling 24 hours, ten requests per rolling hour and 30 per rolling day, ten reports per rolling day across post and message reports, and five handover review requests per rolling day. It rejects repeat reports of the same message or initial response by the same reporter. These initial limits require real-world review and do not replace an emergency channel. Events are cleaned when the same account next uses the action; a scheduled cleanup for inactive accounts remains to be designed. Direct app access to unguarded handover functions is revoked. Review requests now enter the administrator moderation queue. Verify Supabase Auth's hosted sign-up and recovery limits separately; they are not set by this migration.

## Administrator moderation

Apply `migrations/20261216000000_admin_foundation.sql` after the safety migration before releasing the moderation screens. It adds two actor types only: regular users and administrators. Administrator access is read from `private.admin_users` by `private.is_admin()`, which also requires a confirmed `@cvsu.edu.ph` email and a non-suspended account. There is no moderator role. Administrators can grant or revoke the role from the Users screens, with last-administrator and self-revocation protection. Administrative tables have no client grants; the app uses RPCs, and every RPC checks the role again.

Apply `migrations/20261218000000_admin_dashboard.sql` after the default-admin seed before releasing the administrator dashboard. It adds date-range indexes and the administrator-only `admin_dashboard_overview(p_days integer default 30)` RPC. The RPC returns live totals, a daily trend for the selected range, recovery rates, breakdowns, the newest moderation cases and a merged activity feed. It accepts 1–365 days; the app offers 7, 30 and 90. Everything is computed from current tables rather than cached counters, so no backfill is needed. The new indexes affect large projects only; check query time on a realistic dataset before relying on the dashboard in production. The app uses the same RPC for the administrator Overview tab; `/admin` and `/admin/moderation` remain deeper entry points, and the role-aware main tabs need no further database changes.

Apply `migrations/20261219000000_content_moderation_notifications.sql` after the dashboard migration before releasing the updated moderation screens. It adds generic `content_hidden` and `content_restored` in-app notifications for the owner of a post, message or response when an administrator hides or restores it. The notification routes the owner to My posts or My requests; the internal moderation reason is not included. Notifications for content hidden before this migration are not backfilled.

Apply `migrations/20261220000000_admin_users.sql` after the moderation-notification migration before releasing the Users screens. It adds the administrator-only `admin_search_users`, `admin_get_user`, `admin_grant_role` and `admin_revoke_role` RPCs. Search is paged and filters by administrators, restricted, suspended and unverified accounts. Detail returns profile, verification, role state, restriction history, recent posts and reports, current sessions and account-related audit entries. A grant requires a confirmed `@cvsu.edu.ph` email and a non-suspended account. Self-revocation is rejected, which also protects the last active administrator; revocation is enforced on the next RPC. Grants and revocations are audited. Administrator rows have no expiry or review date yet.

Apply `migrations/20261221000000_admin_items.sql` after the Users migration before releasing the Items and Requests screens. It adds administrator-only item and request directories: `admin_list_items`, `admin_get_item`, `admin_get_item_contact`, `admin_hide_item`, `admin_restore_item`, `admin_list_claims`, `admin_get_claim`, `admin_hide_claim_response` and `admin_restore_claim_response`. Item search covers item text, description and owner name or email; request search covers the item and both participant names or emails. Both directories support filters, date ranges and paging with `total_count`.

Item detail exposes photos, owner summary, request summaries, related cases, counts and audit. Contact details require an explicit `admin_get_item_contact` call, which writes `item_contact_viewed`. Request detail shows the opening response, participant restriction levels, handover state, message count and last activity; claim message bodies are never returned. A hidden opening response is shown to administrators from the evidence log while participants see a placeholder.

Hide and restore use `private.moderation_evidence` with `case_id = null` for standalone actions and the existing audit and owner-notification triggers. The report case screen and the new item/request screens can restore content hidden by the other screen because restore matches the protected content, not only the original case. Add teardown entries for the new RPCs; no new private tables are created. `npm run test:admin-items` covers access checks, search/filter/paging, detail privacy, contact audit, evidence, notifications and cross-screen restoration.

Apply `migrations/20261222000000_admin_audit_log.sql` after the Items migration before releasing the audit log. It adds an action/date index and the administrator-only `admin_list_audit_log` RPC for the read-only `/admin/audit` browser. The RPC returns the actor, action, target, case, detail, timestamp and a stable `total_count`; audit rows are never updated or deleted from the app.

Apply `migrations/20261223000000_admin_audit_log_filters.sql` after the audit-log migration before releasing the updated browser. It replaces the earlier six-argument RPC with actor, case and single-record filters, adds strict search/date/offset/limit validation, adds an actor/date index, and adds `admin_get_audit_filter_options()` so the action and target-type chips come from the stored rows. The migration drops the old overload first; without that, Postgres would keep both signatures. No audit history is rewritten, so older entity-type aliases must continue to map in the app. `npm run test:admin-audit` covers access, filters, search, paging, validation, derived options and overload removal.

Apply `migrations/20261224000000_account_notification_fixes.sql` after the audit-log migrations before releasing restriction notices. It adds `account_restricted` and `account_restriction_lifted` notifications for limited and suspended accounts, keeps warnings internal, and lets suspended members read and mark read their own notification inbox and load their own profile. It also adds `get_my_account_status()` for the Profile status card. The administrator reason stays in the audit log. Redeploy `send-notification` so the new kinds get safe lock-screen titles; delivery still requires the notifications INSERT webhook, `PUSH_WEBHOOK_SECRET` and registered devices. `npm run test:admin` covers restriction notices, suspension inbox/profile reads and account status.

### Default development administrator

The fresh-install schema and the `20261217000000_default_admin_seed.sql` migration create a bootstrap administrator only on a brand-new database. The seed skips when an active administrator already exists and also skips when any account has already been created, so applying migrations to a live project never adds a known-password account:

- **Email:** `admin@cvsu.edu.ph`
- **Password:** `founditadmin123`

The app signs in with email, not a separate username. Change this password immediately after the first sign-in. These credentials are in the repository and are not safe for production; do not leave this account on the default password. The seed does not overwrite an administrator that is already configured and does not run once any account exists. On a brand-new database it confirms the account's email and sets this password. Remove or replace the account before deploying.

For a production rebuild without the default account, run `set app.seed_default_admin = 'off';` before `schema.sql` in the same SQL Editor session. To remove an existing default account, run `seeds/remove_default_admin.sql`, which revokes access by default and includes a commented-out destructive delete. Remove or replace the account before deploying.

Seed or revoke an administrator in the SQL Editor. Replace the email first. Granting requires the account to have signed up already.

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

The account must reopen the app or sign in again for the Profile entry to appear or disappear. Even a stale entry cannot perform administrative actions after revocation, because the RPCs re-check the role.

The queue combines post reports, response/message reports and handover review requests. Administrators can filter by status and source, move a case through `submitted`, `in_review` and `resolved`, set priority and outcome, add internal notes, reply to the reporter, inspect contact details, hide or restore reported content, restrict the reported account, and review related cases and an audit log. Case updates use a version check, so a stale screen receives `CASE_CONFLICT` instead of overwriting another administrator's work.

Hiding a reported post or message removes it from normal reads; its owner and existing request participants can still see a hidden post. A hidden initial response is replaced with `[Content hidden by an administrator]`. The original is copied to `private.moderation_evidence` first and can be restored. Account restrictions are `warning` (recorded only), `limited` (no new requests, messages, reports or review requests) and `suspended` (no normal reads and no writes). Restrictions and contact-detail access are audited. Internal notes and audits are never exposed to reporters.

Existing post, request or profile deletions can still delete related case rows through cascades. Decide retention, staffing, escalation and appeal policies before treating the queue as a production moderation service. See [ADMIN_MODERATION.md](../docs/agent-notes/ADMIN_MODERATION.md) for the full behavior and verification steps. `npm run test:admin` checks the main paths against an isolated local database, including restriction notices and suspended inbox reads; `npm run test:admin-dashboard` checks the overview metrics and access; `npm run test:admin-items` checks the item and request directories; `npm run test:admin-audit` checks the audit browser filters, options, paging and access. None replaces testing with real Supabase Auth, Storage, Realtime and multiple devices.

## Demo seed data (development only)

`seeds/demo.sql` is an optional dataset for looking through the app without creating accounts and reports by hand. It is not part of `schema.sql` or `migrations/`, so a normal rebuild never contains it.

It creates:

- 8 demo accounts with the shared password `demo12345`:
  `demo.maria@cvsu.edu.ph`, `demo.jose@cvsu.edu.ph`, `demo.ana@cvsu.edu.ph`, `demo.carlo@cvsu.edu.ph`, `demo.liza@cvsu.edu.ph`, `demo.paolo@cvsu.edu.ph`, `demo.bea@cvsu.edu.ph`, and `demo.miguel@cvsu.edu.ph`.
- 13 posts, 7 requests, 2 request messages, 3 post reports, 1 chat report and 1 handover appeal.
- 5 moderation cases, including one `in_review` case with an internal note and a reporter reply, and one `resolved` case.
- No uploaded images, so no Storage objects are required.

Run `seeds/demo.sql` in the SQL Editor after the schema. It is idempotent and can be run again. The seed only enriches moderation cases while they are still `submitted`, so it will not overwrite decisions made by a real administrator.

To remove it, run `seeds/demo_cleanup.sql`. It deletes only the fixed demo accounts and their cascaded data; real accounts, the default administrator and real posts remain. Run the cleanup before `drop_schema.sql` if you plan to rebuild, because the teardown preserves Auth users and would otherwise leave the demo accounts without profiles.

For deployment, do not run `seeds/demo.sql`. A `drop_schema.sql` → `schema.sql` rebuild has no demo data. `npm run test:seeds` verifies the seed counts, idempotence, cleanup isolation and the default-admin opt-out against an isolated local database. See [DEMO_SEED.md](../docs/agent-notes/DEMO_SEED.md) for the fixed IDs and verification details.
