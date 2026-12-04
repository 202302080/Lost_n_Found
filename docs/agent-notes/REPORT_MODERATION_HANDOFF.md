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

## Database and rollout

Apply `supabase/migrations/20261214000000_report_foundation.sql` after the earlier migrations before releasing the updated client. The fresh-install schema and teardown script also include these objects. The migration does not create moderator accounts, grant moderator privileges, send notifications, or deploy any review tools. Test on a Supabase test project before production.
