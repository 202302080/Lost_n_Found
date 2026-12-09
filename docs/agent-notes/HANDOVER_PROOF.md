# Handover proof and Home handover status

`20261240000000_handover_status_and_proof.sql` adds both features. Apply it together with the updated client: it replaces `verify_handover_code(uuid,text,text)` with a four-argument version that requires proof, so **older app builds can no longer verify a handover** until they update.

## Proof of meetup (`20261242000000_owner_meetup_proof.sql`)

The handover order is: request sent → poster accepts → proof of meetup → handed over. The first proof migration had the finder take the photos and needed a separate "Confirm receipt" step. The meetup-proof migration replaces that flow.

- **Owner takes the photos.** The owner is the person who lost the item: the poster on a lost post, the requester on a found post. At the meetup they take 1–3 photos. Native apps use the camera; the web uses the photo library.
  - Photos go to the private `handover-proofs` bucket at `<uid>/<claim_id>/<random>`.
  - Only the owner of an accepted request on an active post may upload.
- **The code is issued only with photos.** `generate_handover_code(p_claim_id, p_proof_paths, p_note)` checks the paths, then issues the code and stores the paths and the optional owner message on the `private.handover_codes` row.
  - If no paths are given, a new code reuses the photos from the previous unused code.
  - `get_handover_code_status` returns `proof_count`.
  - Photos attached to a code cannot be deleted.
- **The finder's verification completes the handover in one step.** `verify_handover_code(p_claim_id, p_code, p_token, p_note)` is called by the finder. It:
  1. checks that the finder isn't blocked, before anything else;
  2. checks the code;
  3. records the photos in `private.handover_proofs` with the owner as uploader;
  4. posts the owner's message, dated when the code was issued, then the finder's message;
  5. marks the request completed and the post returned;
  6. returns `completed`.

  A code issued without photos returns `expired`.
- **Handovers started under the old flow still finish.** Where the finder already verified under the earlier order, `complete_handover` still finishes it, and the app still shows "Confirm receipt" for those.
- **Recorded proof can't be changed.** The rows are append-only, and recorded files can't be updated or deleted. An unused upload may be deleted by the person who uploaded it. The app deletes one when the sheet closes before a code is issued.
- **Who can see it.** `get_handover_proofs` shows the proof to both participants and to administrators. The finder sees the photos only after verifying.
- **Deletion and retention.** Deleting the request, post or account cascades the proof rows. Storage files are not removed automatically. A photo shows the meetup, not who owns the item.

## Home handover status

- `public.post_handovers` holds one row per post while it has an accepted request, maintained by a trigger on `post_claims` and backfilled on migration. It exposes only `post_id` and `started_at`, to verified users who can see the post. A computed column was not used because PostgREST passes the whole `posts` row, which includes columns signed-in users cannot read.
- The feed embeds it as `handover`. Status filter values: Active (default), Open (no accepted request), In handover, Returned, All. Cards show an "In handover" badge.
- Home pins the signed-in user's active lost posts that match the current filters, above a "Latest posts" separator, with their request state. Tapping opens the accepted request, the post's requests or the post. The pinned section is hidden for the Found and Returned filters.

`npm run test:handover-proof` runs against an isolated database. It checks owner-only uploads before the code, validated paths, one-step completion, message order, photo reuse, the old-flow receipt, immutability, visibility, suspension and the feed flag. Test camera capture, uploads on slow networks, retries after a wrong code, cancellation and reopening, and both lost and found posts with real accounts on a Supabase test project.

## Action notes (`20261241000000_action_notes.sql`)

- Accept, decline and cancel go through `transition_post_claim_with_note`. The owner's message comes with `generate_handover_code`, and the finder's with `verify_handover_code`. Both are posted when the code is verified. `complete_handover_with_note` remains only for old-flow handovers. Every note is optional.
- A note becomes a `claim_messages` row labelled with `action_kind`, written in the same transaction as the action. If the action fails, no note is written. If the note is refused (more than 500 characters, account blocked, or account limited), the action is rolled back. The app then keeps the dialog open and asks the user to remove the note.
- Notes skip the accepted-only rule, so a decline note reaches a pending requester. They also skip the chat rate limit. The word filter still applies.
- Test: `npm run test:action-notes`.
