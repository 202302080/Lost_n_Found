# Report moderation handoff

The app records reports of an initial request response or a private message. The reporter chooses a category and supplies a reason. Profile → My reports lists only that person's response and message reports, their status, and the latest moderator reply if one exists. Post reports are a separate existing flow and are not included in this list.

## What exists

- `public.chat_reports` retains the selected content snapshot, the reporter and reported account, category, reason, status and creation time. Existing reports and older clients use `unspecified` as their category. Status starts as `submitted`; `in_review` and `resolved` are reserved for a future reviewer workflow.
- `public.report_claim_content_categorized` checks the category and calls the existing participant-only reporting function in the same transaction. Existing clients can continue using the original function.
- `private.chat_report_replies` is a foundation for replies, with a report ID, author ID, message and timestamp. Authenticated and anonymous app users have no direct table privileges. `public.list_my_chat_reports` returns only the caller's own reports and the latest reply, in pages of 30; it does not expose reported content, other reports, reviewer identity or private contact details.
- The submission acknowledgement confirms storage, not that someone has already reviewed or acted on the report. The My reports screen explains that review and reply tools are not set up yet.

## Work still needed

1. Agree on who can be an administrator or moderator, how they are appointed and revoked, and what each role can do. Use a trusted authorization source; never trust a role supplied by an app client or editable profile metadata.
2. Build a protected moderation interface and server-side operations for viewing reports, assigning work, updating status and creating replies. Verify the caller's role on every operation, validate input and use transactions. Do not give regular users direct write privileges to the reports or replies tables.
3. Add an audit trail for reviewer actions and decide how to notify reporters about updates. No moderator notifications, assignments, response editor, delivery guarantee or automated review are implemented here.
4. Decide retention and escalation policies. Existing `chat_reports` are deleted if their associated request or reporter is deleted, and replies cascade with their report. Change this deliberately if evidence must survive deletion, with appropriate privacy controls.
5. Integrate post reports if desired; they currently use `post_reports` and are not part of this history or reply foundation.
6. Test with separate reporter, reported user, unrelated user, moderator, administrator and unauthenticated accounts. Verify no user can read another person's report, impersonate a reviewer, set statuses, or insert replies; test deleted content, concurrent reviews and notification delivery.

## Proposed moderation workflow

This section is a plan for the group, not functionality already available.

- Bring post, initial-response and message reports into one reviewer queue, while retaining their different source and privacy rules. Show the reported material, category, reason, timestamps and only the context needed to assess the case.
- Limit the queue and every moderation operation to authorized staff using server-enforced roles. Decide who can appoint or revoke moderators and which actions require an administrator. Reviewers must not get general access to unrelated conversations or contact details.
- Let reviewers claim or assign a case, record private notes, move it through submitted, in review and resolved, and record an outcome. Protect against two reviewers making conflicting changes.
- Provide a reporter-visible reply separately from internal notes. Notify the reporter when an appropriate update is published, without disclosing their report or identity to the reported user by default.
- Define allowed actions and required evidence: no action, request more information, remove content, restrict or suspend access, or escalate to the designated campus contact. Define an urgent-threat process and who monitors it; do not present the app as an emergency service.
- Record an audit trail including reviewer identity, action, time, reason and before/after status. Provide a process for corrections or appeals, without promising a result or response time the group cannot meet.
- Agree on a retention and deletion policy before preserving additional evidence. Today deleting the request or reporter can delete a report and its replies; preservation must be deliberate, restricted, time-bounded and reviewed for privacy obligations.
- Before launch, test role checks, report visibility, duplicate reports, unsafe or malicious replies, simultaneous reviewers, account restrictions, escalation, notifications, retention, deletion and appeals. Audit all paths using direct API calls as well as the app.

## Handover review requests and appeals

The safety migration adds `private.handover_appeals`, `public.request_handover_review`, and `public.list_my_handover_reviews`. Either participant can voluntarily submit one open review request per handover; the app does not confirm that the other person filed a report. These requests are private to the submitter in the app and are rate limited. Both participants can independently submit their own account of events. A blocked handover cannot be verified or completed, but either participant can still cancel or request review. A safety restriction can be inferred from the handover becoming unavailable; do not describe blocking as completely undetectable.

No reviewer queue, appeal decisions, moderator replies or staff notifications are implemented for these records. The future moderator tool should join both sides' voluntary submissions and relevant reports only for authorized reviewers, preserve the confidentiality of reports, avoid exposing either participant's explanation to the other by default, and give each person a fair chance to respond to an actual moderation action. Define appeal deadlines, evidence retention, conflicts of interest and escalation with the operator; do not promise automatic reversal or imply a block must be removed. These appeal records currently cascade when the claim or submitting profile is deleted, so decide evidence retention before production. The existing reports table and appeal table must not be treated as a complete moderation system until staffed and tested.

## Database and rollout

Apply `supabase/migrations/20261214000000_report_foundation.sql` after the earlier migrations before releasing the updated client. The fresh-install schema and teardown script also include these objects. The migration does not create moderator accounts, grant moderator privileges, send notifications, or deploy any review tools. Test on a Supabase test project before production.
