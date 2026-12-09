# Handover proof and Home handover status

`20261240000000_handover_status_and_proof.sql` adds both features. Apply it together with the updated client: it replaces `verify_handover_code(uuid,text,text)` with a four-argument version that requires proof, so **older app builds can no longer verify a handover** until they update.

## Proof photos

- The giver (the finder: the requester on a lost post, the poster on a found post) must attach 1–3 photos before scanning or entering the recipient's code. Native apps take a fresh camera photo; the web uses the photo library.
- Photos upload to the private `handover-proofs` bucket at `<uid>/<claim_id>/<random>`. Storage policies allow uploads only by the giver of an accepted request on an active post.
- `verify_handover_code(p_claim_id, p_code, p_token, p_proof_paths)` checks the giver, path prefix, object existence and that a path is not already used. It validates proof before checking the code, so proof errors are not counted as code attempts. Only a `verified` result records the paths in `private.handover_proofs`, in the same transaction as the verification.
- Recorded proof is append-only: rows cannot be updated, clients have no update policy on the bucket and cannot delete a recorded object. Unused uploads (for example after a wrong code, or when the sheet is closed) may be deleted by their uploader, and the app does so on a best-effort basis. Orphaned files may still remain after crashes or lost connections.
- `get_handover_proofs(p_claim_id)` returns proof to both participants and administrators. The request screen and the administrator request detail show it.
- Deleting the request, post or account still cascades the proof rows. Storage files are not deleted automatically, as with other images. Decide evidence retention before relying on it for disputes. A photo shows what was presented at the handover, not who owns the item.

## Home handover status

- `public.post_handovers` holds one row per post while it has an accepted request, maintained by a trigger on `post_claims` and backfilled on migration. It exposes only `post_id` and `started_at`, to verified users who can see the post. A computed column was not used because PostgREST passes the whole `posts` row, which includes columns signed-in users cannot read.
- The feed embeds it as `handover`. Status filter values: Active (default), Open (no accepted request), In handover, Returned, All. Cards show an "In handover" badge.
- Home pins the signed-in user's active lost posts that match the current filters, above a "Latest posts" separator, with their request state. Tapping opens the accepted request, the post's requests or the post. The pinned section is hidden for the Found and Returned filters.

`npm run test:handover-proof` checks giver-only uploads, required and validated paths, atomic recording, immutability, visibility, suspension and the feed flag against an isolated database. Test camera capture, uploads on slow networks, retries after a wrong code, cancellation and reopening, and both lost and found posts with real accounts on a Supabase test project.

## Action notes (`20261241000000_action_notes.sql`)

- Accept, decline and cancel go through `transition_post_claim_with_note`, and confirming receipt goes through `complete_handover_with_note`. `verify_handover_code` takes an optional `p_note`. Every note is optional.
- A note becomes a `claim_messages` row labelled with `action_kind`, written in the same transaction as the action. If the action fails, no note is written. If the note is refused (more than 500 characters, account blocked, or account limited), the action is rolled back. The app then keeps the dialog open and asks the user to remove the note.
- Notes skip the accepted-only rule, so a decline note reaches a pending requester. They also skip the chat rate limit. The word filter still applies.
- Test: `npm run test:action-notes`.
