# Report moderation handoff

The app records reports of a post, an initial request response or a private message, plus voluntary handover review requests. The reporter chooses a category and supplies a reason. Profile → My reports lists the caller's own reports and handover review requests, their status, and the latest administrator reply. All three sources now enter one administrator queue.

## What exists

- `public.chat_reports` retains the selected content snapshot, the reporter and reported account, category, reason, status and creation time. Existing reports and older clients use `unspecified` as their category.
- `public.report_claim_content_categorized` checks the category and calls the existing participant-only reporting function in the same transaction. Existing clients can continue using the original function.
- `private.chat_report_replies` remains for compatibility. New reporter replies are stored in `private.moderation_comments` and only the latest reporter-visible reply is returned to its reporter.
- `private.moderation_cases`, `private.moderation_comments`, `private.moderation_evidence`, `private.account_restrictions` and `private.admin_audit_log` implement the administrator workflow. See `ADMIN_MODERATION.md` for the role model, bootstrap SQL, actions and limits.
- `public.list_my_reports` returns only the caller's own post reports, response/message reports and handover review requests, in pages of 30. `public.get_my_admin_status` is for showing the app entry point; all administrative RPCs check the database role again.
- The submission acknowledgement confirms storage, not that the report is valid or that an administrator has already reviewed it. A reply or status change creates an in-app notification.

## Role model

There are two actors: regular users and administrators. There is no moderator role and no case assignment. Administrators are stored in `private.admin_users`; they can grant or revoke the role from the Users screens, subject to self-revocation and last-administrator protection. `private.is_admin()` also requires a confirmed CVSU email and a non-suspended account. Administrative tables have no client grants; the app uses `security definer` RPCs.

Do not reintroduce a role stored in profiles, user metadata or the app client. Any future role expansion must keep the same server-side check on every operation.

## Implemented workflow

- Post reports, response/message reports and handover review requests create cases in `private.moderation_cases`.
- Administrators can filter the queue by status and source, move a case through `submitted`, `in_review` and `resolved`, set priority and outcome, and record an internal rationale.
- Updates use an expected version. A stale screen receives `CASE_CONFLICT` and must reload instead of overwriting another administrator's work.
- Internal notes stay administrator-only. Reporter-visible replies appear in My reports and create an in-app notification.
- Administrators can view case contact details; this is audited. There is no general access to unrelated conversations.
- Reported posts and messages can be hidden and restored. A hidden initial response is replaced with `[Content hidden by an administrator]`. The original is copied to `private.moderation_evidence` first.
- Account restrictions are `warning`, `limited` and `suspended`. Restrictions can be lifted with a reason and are audited.
- Legacy chat-report and handover-appeal statuses stay in step with the case.
- The case screen shows related cases and a compact audit log.

## Remaining operational work

1. Agree on who may be an administrator, how appointments and revocations are reviewed, and how the shared queue is staffed. Appointment is available in the Users screens, with no dual control, expiry, or review date yet.
2. Decide retention and escalation policies. Deleting the associated post, request or profile can still cascade to case rows. Preservation of evidence must be deliberate, restricted, time-bounded and reviewed for privacy obligations.
3. Add a real urgent-threat process and on-call monitoring. The app is not an emergency service and the queue does not guarantee a response time.
4. Define how reporters are told about outcomes and how restrictions can be appealed. A reply is manual; there is no automated decision, guaranteed delivery or status explanation beyond the reply text.
5. Test on a Supabase test project with separate reporter, reported user, unrelated user, administrator, suspended account and unauthenticated accounts. Verify role revocation while signed in, concurrent case edits, content hiding and restoration, restriction effects, notifications, Realtime and deletion cascades.
6. Audit all paths using direct API calls as well as the app. Regular users must not read another person's report, impersonate an administrator, set statuses, insert notes or insert replies.

## Handover review requests and appeals

The safety migration adds `private.handover_appeals`, `public.request_handover_review`, and `public.list_my_handover_reviews`. Either participant can voluntarily submit one open review request per handover; the app does not confirm that the other person filed a report. These requests are private to the submitter in the app and are rate limited. Both participants can independently submit their own account of events. A blocked handover cannot be verified or completed, but either participant can still cancel or request review. A safety restriction can be inferred from the handover becoming unavailable; do not describe blocking as completely undetectable.

Handover review requests now enter the administrator queue as their own source kind. The administrator can read the explanation and the related request context, but the app does not reveal either participant's explanation to the other by default. Define appeal deadlines, evidence retention, conflicts of interest and escalation with the operator; do not promise automatic reversal or imply a block must be removed. These records cascade when the claim or submitting profile is deleted, so decide evidence retention before production.

## Database and rollout

Apply `supabase/migrations/20261214000000_report_foundation.sql`, `20261215000000_safety_and_appeals.sql`, `20261216000000_admin_foundation.sql` and `20261217000000_default_admin_seed.sql` in order. The fresh-install schema and teardown script also include these objects. The seed migration creates `admin@cvsu.edu.ph` with a development password only while no administrator exists; change that password immediately and do not leave it enabled in production. See `ADMIN_MODERATION.md` for additional bootstrap SQL. Test on a Supabase test project before production.
