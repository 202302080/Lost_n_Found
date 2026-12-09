# Conversation limits and live messages

Messages are for coordinating a lost or found item and its handover. Conversations belong to a request and remain writable only while the request is accepted. Blocking and reporting continue to work as before. Rate limits control volume; they cannot determine whether a message is on topic.

## Limits

For each signed-in account, the server allows:

- One message every 5 seconds, across all conversations.
- 20 messages per conversation in a rolling hour.
- 60 messages across all conversations in a rolling 24 hours.

The sender can retry when all applicable windows allow it. The composer displays the wait and keeps the draft. A successful send also starts a short local cooldown; the database is authoritative across devices. Initial request descriptions are not messages and are not counted.

`public.send_claim_message` validates the participant, request state, block status, and message before recording the message and its rate event in one transaction. An account-scoped transaction lock prevents concurrent requests bypassing the limit. The private rate-event table is not exposed to app clients and survives request deletion. It is seeded from the previous 24 hours of existing messages during migration. Expired events for an account are removed when that account next sends; inactive accounts' expired events remain until they send again. Arrange periodic database cleanup if storage growth warrants it, deleting only events older than 24 hours.

## Live updates

The migration adds `claim_messages` to the Supabase Realtime publication when it exists. The existing participant-only row security policy still controls who receives messages. While a conversation is open, the app subscribes to inserts and merges messages by ID. It also refreshes the latest messages on subscription, on foregrounding, and every 15 seconds while active to recover from dropped events or an unavailable Realtime connection. The refresh button remains available.

## Deployment and checks

Apply `supabase/migrations/20261208000000_message_rate_realtime.sql` after the preceding migrations before releasing the updated app. Confirm the Supabase Realtime publication exists and includes `public.claim_messages`; enable Realtime for that table in the project if needed. Existing clients still receive server-side limits but may show a generic send error.

Test with two verified participants and a third unrelated account: check live delivery without reopening, reconnect and foreground recovery, privacy, 5-second spacing, conversation and account limits across devices, concurrent sends, preserved drafts, blocked users, and closed requests. Test realistic handovers and adjust the thresholds if they prevent legitimate coordination.

## Messages tab

Members have a Messages tab listing their conversations, newest activity first. Apply `20261239000000_conversation_list.sql` before releasing the client; without it the tab shows the database-out-of-sync error. `public.list_my_conversations(p_limit, p_offset)` is `security invoker`, so the existing participant, hidden-message, suspension and MFA policies decide what each caller sees. It lists accepted requests, even without messages, and closed requests that have at least one visible message. Pending requests are not listed because they cannot be messaged.

The unread count per conversation and the tab badge are unread `message_received` notifications; there is no separate per-message read receipt. Opening a conversation, receiving a live message while it is open, and leaving it mark that request's message notifications read, which also clears them from the Notifications badge. The list reloads on focus, app resume and every notification insert or read event. Paging uses offsets ordered by activity, so a conversation can move between pages while you load more; rows are de-duplicated by request. `npm run test:conversations` checks participants, ordering, previews, unread counts, paging bounds, hidden messages, closed requests and suspension against an isolated database. Test live updates, badges and read state with two accounts on a Supabase test project.

Apply `20261227000000_accepted_request_messages.sql` with the updated client. The initial response is still available while pending; existing conversation messages remain readable after a request closes. The send RPC checks acceptance under the request row lock, preserving the existing rate limits and block checks.
