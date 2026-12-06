# Demo seed data

`supabase/seeds/demo.sql` is an optional development dataset. It is deliberately not part of `supabase/schema.sql` or `supabase/migrations/`, so production rebuilds never include it.

## Contents

- 8 confirmed accounts under `demo.*@cvsu.edu.ph`; the shared password is `demo12345`.
- 13 posts (7 found, 6 lost), including one returned post.
- 7 requests: 3 pending, 2 accepted, 1 completed, 1 cancelled.
- 2 messages on the accepted umbrella request.
- 3 post reports, 1 chat report and 1 handover appeal.
- 5 moderation cases: 3 post reports, 1 chat report and 1 handover appeal.
- If `admin@cvsu.edu.ph` exists, one case is moved to `in_review` with an internal note and a reporter reply, and one case is resolved with `no_action`.
- No images are seeded, so no Storage objects are needed.

## Fixed IDs

| Range | Object |
| --- | --- |
| `d0000000-…-000000000001` to `…008` | auth users |
| `d1000000-…-000000000001` to `…008` | auth identities |
| `e0000000-…-000000000001` to `…013` | posts |
| `f0000000-…-000000000001` to `…007` | requests |
| `f1000000-…-000000000001` to `…002` | request messages |
| `a0000000-…-000000000001` to `…003` | post reports |
| `a1000000-…-000000000001` | chat report |
| `a2000000-…-000000000001` | handover appeal |
| `a3000000-…-000000000001` to `…003` | moderation comments |

The full UUIDs are written in the seed and cleanup files.

## Apply and remove

Run `supabase/seeds/demo.sql` in the SQL Editor after the schema. It is idempotent. It only changes moderation status while the case is still `submitted`, so rerunning it does not overwrite a real administrator's decision.

Run `supabase/seeds/demo_cleanup.sql` to remove the dataset. It deletes only the fixed demo accounts. Cascades remove their profiles, posts, requests, messages, reports, appeals and notifications. It also removes moderation cases, comments, evidence, audit rows and case notifications tied to those accounts, while leaving real accounts, the default administrator and real content intact.

`supabase/drop_schema.sql` preserves Auth users. Run the demo cleanup before a teardown, or the demo Auth accounts remain without profiles after a rebuild.

## Deployment

- Do not run `demo.sql` on the final database.
- A `drop_schema.sql` → `schema.sql` rebuild contains no demo data.
- To rebuild without the default administrator, run `set app.seed_default_admin = 'off';` before `schema.sql` in the same SQL Editor session.
- To remove an existing default administrator, run `supabase/seeds/remove_default_admin.sql`. It revokes access by default; the destructive account delete is commented out.

## Verification

`npm run test:seeds` uses isolated in-memory PostgreSQL and checks:

- the fresh schema still seeds the default administrator;
- the demo counts and statuses;
- a second seed run does not duplicate or overwrite anything;
- cleanup removes only demo data;
- the default-admin opt-out skips the account;
- the demo seed works when no administrator exists.

`npm run validate:schema` also checks that the admin seed in `schema.sql` still matches its migration.
