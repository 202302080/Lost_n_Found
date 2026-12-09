// Isolated checks for system bug reports. Never connects to a project.
const assert = require('node:assert/strict')
const { database, read, actor, admin, scalar } = require('./validate-schema.cjs')

const ids = {
  reporter: '40000000-0000-4000-8000-000000000001',
  outsider: '40000000-0000-4000-8000-000000000002',
  admin: '40000000-0000-4000-8000-000000000003',
}

async function rejects(promise, pattern, label) {
  try {
    await promise
  } catch (error) {
    assert.match(String(error?.message || error), pattern, label)
    return
  }
  assert.fail(`${label || 'Expected an error'} did not fail`)
}

async function main() {
  const db = await database()
  try {
    await db.exec(read('supabase/schema.sql'))
    await db.query(
      `insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
       values ($1,'reporter@cvsu.edu.ph',now(),'{"first_name":"Bug","last_name":"Reporter"}'),
              ($2,'outsider@cvsu.edu.ph',now(),'{"first_name":"Other","last_name":"User"}'),
              ($3,'admin@cvsu.edu.ph',now(),'{"first_name":"Admin","last_name":"User"}')`,
      [ids.reporter, ids.outsider, ids.admin],
    )
    await admin(db)
    await db.query(`insert into private.admin_users(user_id) values ($1) on conflict do nothing`, [ids.admin])

    await actor(db, ids.reporter)
    await rejects(
      db.query(`select public.submit_bug_report('ui_layout','normal','bad','Too short')`),
      /5 and 120/,
      'short title rejected',
    )
    await rejects(
      db.query(`select public.submit_bug_report('ui_layout','normal','Valid title','Short')`),
      /10 to 2000/,
      'short description rejected',
    )

    const bugId = await scalar(
      db,
      `select public.submit_bug_report('ui_layout','high','Images fail to load','When opening a post detail, images stay blank on Android.','1.0.0','android','{"model":"Pixel 8"}'::jsonb)`,
    )
    assert.ok(bugId)

    // Reporter sees only their own bug report.
    const myBugs = (await db.query('select * from public.list_my_bug_reports(0)')).rows
    assert.equal(myBugs.length, 1)
    assert.equal(myBugs[0].status, 'open')
    assert.equal(myBugs[0].severity, 'high')

    await actor(db, ids.outsider)
    assert.equal((await db.query('select * from public.list_my_bug_reports(0)')).rows.length, 0)
    await rejects(db.query('select * from public.admin_list_bug_reports()'), /Admin access required/)
    await rejects(db.query('select public.admin_get_bug_report($1)', [bugId]), /Admin access required/)
    await rejects(db.query('select public.admin_update_bug_report($1,0,$2,$3,$4)', [bugId, 'in_progress', 'high', null]), /Admin access required/)

    // Admin received bug_report_created notification and can triage.
    await actor(db, ids.admin)
    assert.equal(
      await scalar(db, `select count(*)::int from public.notifications where recipient_id=$1 and kind='bug_report_created' and bug_report_id=$2`, [ids.admin, bugId]),
      1,
    )
    const queue = (await db.query(`select * from public.admin_list_bug_reports('open','high','Android',0,30)`)).rows
    assert.equal(queue.length, 1)
    assert.equal(queue[0].id, bugId)

    const detail = await scalar(db, 'select public.admin_get_bug_report($1)', [bugId])
    assert.equal(detail.bug.title, 'Images fail to load')
    assert.equal(detail.reporter.email, 'reporter@cvsu.edu.ph')

    const updated = await scalar(
      db,
      `select public.admin_update_bug_report($1,0,'resolved','high','Fixed in the latest build.')`,
      [bugId],
    )
    assert.equal(updated.bug.status, 'resolved')
    assert.equal(updated.bug.version, 1)
    assert.equal(updated.audit.length, 1)
    assert.equal(updated.audit[0].action, 'bug_report_updated')

    await rejects(
      db.query(`select public.admin_update_bug_report($1,0,'closed','low',null)`, [bugId]),
      /BUG_CONFLICT/,
    )

    // Reporter sees updated status, resolution note, and notification.
    await actor(db, ids.reporter)
    const afterUpdate = (await db.query('select * from public.list_my_bug_reports(0)')).rows[0]
    assert.equal(afterUpdate.status, 'resolved')
    assert.equal(afterUpdate.resolution_note, 'Fixed in the latest build.')
    assert.equal(
      await scalar(db, `select count(*)::int from public.notifications where recipient_id=$1 and kind='bug_report_updated' and bug_report_id=$2`, [ids.reporter, bugId]),
      1,
    )

    // Rate limit: 4 more submissions succeed, 6th within 24h fails.
    for (let i = 0; i < 4; i++) {
      await db.query(`select public.submit_bug_report('other','low',$1,$2)`, [`Bug title ${i}`, 'Detailed description for rate limit check.'])
    }
    await rejects(
      db.query(`select public.submit_bug_report('other','low','Sixth bug','Detailed description for rate limit check.')`),
      /daily limit of 5/,
    )

    console.log('System bug reports submission, rate limits, admin queue, conflict check, audit and notifications passed.')
  } finally {
    await db.close()
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
