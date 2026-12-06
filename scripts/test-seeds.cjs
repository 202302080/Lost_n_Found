// Isolated checks for the optional demo seed. Never connects to a project.
const assert = require('node:assert/strict')
const { database, read, scalar } = require('./validate-schema.cjs')

const demo = read('supabase/seeds/demo.sql')
const cleanup = read('supabase/seeds/demo_cleanup.sql')
const schema = read('supabase/schema.sql')

const realUser = '90000000-0000-4000-8000-000000000001'
const realPost = '90000000-0000-4000-8000-000000000002'

async function counts(db) {
  return {
    users: await scalar(db, `select count(*)::int from auth.users where email like 'demo.%@cvsu.edu.ph'`),
    posts: await scalar(db, `select count(*)::int from public.posts where id::text like 'e0000000-%'`),
    claims: await scalar(db, `select count(*)::int from public.post_claims where id::text like 'f0000000-%'`),
    messages: await scalar(db, `select count(*)::int from public.claim_messages where id::text like 'f1000000-%'`),
    postReports: await scalar(db, `select count(*)::int from public.post_reports where id::text like 'a0000000-%'`),
    chatReports: await scalar(db, `select count(*)::int from public.chat_reports where id::text like 'a1000000-%'`),
    appeals: await scalar(db, `select count(*)::int from private.handover_appeals where id::text like 'a2000000-%'`),
    cases: await scalar(db, `select count(*)::int from private.moderation_cases`),
    comments: await scalar(db, `select count(*)::int from private.moderation_comments where id::text like 'a3000000-%'`),
  }
}

async function main() {
  const db = await database()
  try {
    await db.exec(schema)

    // The existing admin bootstrap is unchanged.
    assert.equal(await scalar(db, `select count(*)::int from auth.users where email='admin@cvsu.edu.ph'`), 1)
    assert.equal(await scalar(db, `select count(*)::int from private.admin_users where revoked_at is null`), 1)

    // A non-demo account and post must survive the demo cleanup.
    await db.query(
      `insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
       values ($1,'real@cvsu.edu.ph',now(),'{"first_name":"Real","last_name":"User"}')`,
      [realUser],
    )
    await db.query(
      `insert into public.posts(id,user_id,type,item,contact,messenger,location,description)
       values ($1,$2,'found','Keep this item','09170000009','Real User','Campus','This row must survive cleanup.')
       on conflict (id) do nothing`,
      [realPost, realUser],
    )

    await db.exec(demo)
    const first = await counts(db)
    assert.deepEqual(first, {
      users: 8,
      posts: 13,
      claims: 7,
      messages: 2,
      postReports: 3,
      chatReports: 1,
      appeals: 1,
      cases: 5,
      comments: 3,
    })

    // Running the seed again must not duplicate anything or overwrite actions.
    await db.exec(demo)
    assert.deepEqual(await counts(db), first)

    assert.equal(await scalar(db, `select count(*)::int from private.moderation_cases where status='in_review' and priority='high'`), 1)
    assert.equal(await scalar(db, `select count(*)::int from private.moderation_cases where status='resolved' and outcome='no_action'`), 1)
    assert.equal(await scalar(db, `select count(*)::int from private.moderation_cases where source_kind='post_report'`), 3)
    assert.equal(await scalar(db, `select count(*)::int from private.moderation_cases where source_kind='chat_report'`), 1)
    assert.equal(await scalar(db, `select count(*)::int from private.moderation_cases where source_kind='handover_appeal'`), 1)
    assert.equal(await scalar(db, `select count(*)::int from private.requester_claim_contact where claim_id='f0000000-0000-4000-8000-000000000004'`), 1)
    assert.equal(await scalar(db, `select status from public.posts where id='e0000000-0000-4000-8000-000000000007'`), 'returned')

    await db.exec(cleanup)
    assert.deepEqual(await counts(db), {
      users: 0,
      posts: 0,
      claims: 0,
      messages: 0,
      postReports: 0,
      chatReports: 0,
      appeals: 0,
      cases: 0,
      comments: 0,
    })
    assert.equal(await scalar(db, `select count(*)::int from public.posts where id=$1`, [realPost]), 1, 'cleanup must not delete a real post')
    assert.equal(await scalar(db, `select count(*)::int from auth.users where email='real@cvsu.edu.ph'`), 1, 'cleanup must not delete a real account')
    assert.equal(await scalar(db, `select count(*)::int from auth.users where email='admin@cvsu.edu.ph'`), 1, 'cleanup must not delete the default administrator')

    console.log('Demo seed counts, idempotence, admin case states and cleanup isolation passed.')
  } finally { await db.close() }

  // The default admin seed can be disabled for a production rebuild.
  const noAdmin = await database()
  try {
    await noAdmin.exec(`select set_config('app.seed_default_admin','off',false)`)
    await noAdmin.exec(schema)
    assert.equal(await scalar(noAdmin, `select count(*)::int from auth.users where email='admin@cvsu.edu.ph'`), 0, 'opt-out must skip the default administrator')
    assert.equal(await scalar(noAdmin, `select count(*)::int from private.admin_users`), 0, 'opt-out must not grant admin access')
    await noAdmin.exec(demo)
    assert.equal(await scalar(noAdmin, `select count(*)::int from auth.users where email like 'demo.%@cvsu.edu.ph'`), 8)
    assert.equal(await scalar(noAdmin, `select count(*)::int from private.moderation_comments`), 0, 'demo seed must work without the default administrator')
    console.log('Default-administrator opt-out and demo seed without an admin passed.')
  } finally { await noAdmin.close() }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
