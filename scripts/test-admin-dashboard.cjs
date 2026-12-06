// Isolated checks for the administrator overview. Never connects to a project.
const assert = require('node:assert/strict')
const { database, read, actor, admin, scalar } = require('./validate-schema.cjs')

const ids = {
  admin: '40000000-0000-4000-8000-000000000001',
  poster: '40000000-0000-4000-8000-000000000002',
  requester: '40000000-0000-4000-8000-000000000003',
  reporter: '40000000-0000-4000-8000-000000000004',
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
       values ($1,'dashadmin@cvsu.edu.ph',now(),'{"first_name":"Dash","last_name":"Admin"}'),
              ($2,'dashposter@cvsu.edu.ph',now(),'{"first_name":"Dash","last_name":"Poster"}'),
              ($3,'dashrequester@cvsu.edu.ph',now(),'{"first_name":"Dash","last_name":"Requester"}'),
              ($4,'dashreporter@cvsu.edu.ph',now(),'{"first_name":"Dash","last_name":"Reporter"}')`,
      [ids.admin, ids.poster, ids.requester, ids.reporter],
    )
    await db.query('insert into private.admin_users(user_id) values ($1)', [ids.admin])

    const post = (status, type, created, suffix) => scalar(db,
      `insert into public.posts(id,user_id,type,item,contact,messenger,location,description,status,created_at)
       values ($1,$2,$3,$4,'09170000000','Dash Poster','Campus','Dashboard fixture', $5, $6) returning id`,
      [`40000000-0000-4000-8000-00000000010${suffix}`, ids.poster, type, `Dash ${type} ${suffix}`, status, created],
    )
    const now = new Date()
    const tenDaysAgo = new Date(now.getTime() - 10 * 86400000)
    const foundActive = await post('active', 'found', now, '1')
    const lostActive = await post('active', 'lost', now, '2')
    const foundReturned = await post('returned', 'found', now, '3')
    const lostReturned = await post('returned', 'lost', now, '4')
    const oldLost = await post('active', 'lost', tenDaysAgo, '5')

    await db.query(
      `insert into public.post_claims(id,post_id,poster_id,requester_id,details,status,created_at,updated_at)
       values ('40000000-0000-4000-8000-000000000201',$1,$2,$3,'Pending request fixture','pending', now() - interval '3 hours', now() - interval '3 hours'),
              ('40000000-0000-4000-8000-000000000202',$4,$2,$3,'Accepted request fixture','accepted', now() - interval '2 hours', now() - interval '2 hours'),
              ('40000000-0000-4000-8000-000000000203',$5,$2,$3,'Rejected request fixture','rejected', now() - interval '2 days', now() - interval '2 days'),
              ('40000000-0000-4000-8000-000000000204',$6,$2,$3,'Completed request fixture','completed', now() - interval '5 days', now()),
              ('40000000-0000-4000-8000-000000000205',$7,$2,$3,'Cancelled request fixture','cancelled', now() - interval '10 days', now() - interval '10 days')`,
      [foundActive, ids.poster, ids.requester, lostActive, foundReturned, lostReturned, oldLost],
    )
    // Keep one request at the top of the activity feed for the assertion below.
    await db.query(`update public.post_claims set created_at = now() + interval '1 minute' where id='40000000-0000-4000-8000-000000000201'`)

    // Reports create moderation cases through the existing trigger.
    await db.query(`insert into public.post_reports(post_id,reporter_id,reason) values($1,$2,'Submitted report fixture')`, [foundActive, ids.reporter])
    await db.query(`insert into public.post_reports(post_id,reporter_id,reason) values($1,$2,'In review report fixture')`, [lostActive, ids.requester])
    await db.query(`insert into public.post_reports(post_id,reporter_id,reason) values($1,$2,'Resolved report fixture')`, [oldLost, ids.reporter])
    const caseIds = (await db.query('select id from private.moderation_cases order by created_at, id')).rows.map(row => row.id)
    assert.equal(caseIds.length, 3)
    await db.query(`update private.moderation_cases set status='in_review', created_at=now() - interval '1 hour' where id=$1`, [caseIds[1]])
    await db.query(`update private.moderation_cases set status='resolved', outcome='no_action', resolved_at=now(), created_at=now() - interval '2 hours' where id=$1`, [caseIds[2]])
    await db.query(`update private.moderation_cases set created_at=now() - interval '30 minutes' where id=$1`, [caseIds[0]])

    await db.query(
      `insert into private.admin_audit_log(actor_id,action,entity_type,entity_id,case_id,detail)
       values ($1,'case_updated','moderation_case',$2,$2,'{"reason":"Dashboard audit fixture"}'::jsonb)`,
      [ids.admin, caseIds[0]],
    )

    // Only administrators can read the overview.
    await actor(db, ids.poster)
    await rejects(db.query('select public.admin_dashboard_overview(30)'), /Admin access required/)

    await actor(db, ids.admin)
    const seven = await scalar(db, 'select public.admin_dashboard_overview(7)')
    assert.equal(seven.range_days, 7)
    assert.equal(seven.totals.users, 5)
    assert.equal(seven.totals.lost_posts, 3)
    assert.equal(seven.totals.found_posts, 2)
    assert.equal(seven.totals.returned_posts, 2)
    assert.equal(seven.totals.active_posts, 3)
    assert.equal(seven.totals.pending_claims, 1)
    assert.equal(seven.totals.accepted_claims, 1)
    assert.equal(seven.totals.completed_claims, 1)
    assert.equal(seven.totals.rejected_claims, 1)
    assert.equal(seven.totals.cancelled_claims, 1)
    assert.equal(seven.totals.approved_claims, 2)
    assert.equal(seven.totals.pending_reports, 1)
    assert.equal(seven.totals.in_review_reports, 1)
    assert.equal(seven.totals.resolved_reports, 1)
    assert.equal(seven.recovery.overall, 0.4)
    assert.equal(seven.recovery.lost, 0.3333)
    assert.equal(seven.recovery.found, 0.5)
    assert.deepEqual(seven.by_type, {
      lost: { total: 3, active: 2, returned: 1 },
      found: { total: 2, active: 1, returned: 1 },
    })
    assert.deepEqual(seven.by_status, { active: 3, returned: 2, hidden: 0 })
    assert.deepEqual(seven.claims_by_status, { pending: 1, accepted: 1, completed: 1, rejected: 1, cancelled: 1 })
    assert.deepEqual(seven.reports_by_status, { submitted: 1, in_review: 1, resolved: 1 })

    // Seven-day trends exclude the ten-day-old post and keep one point per day.
    assert.equal(seven.trend.length, 7)
    assert.equal(seven.trend.reduce((sum, row) => sum + row.posts, 0), 4)
    assert.equal(seven.trend.reduce((sum, row) => sum + row.lost, 0), 2)
    assert.equal(seven.trend.reduce((sum, row) => sum + row.found, 0), 2)
    assert.equal(seven.trend.reduce((sum, row) => sum + row.claims, 0), 4)
    assert.equal(seven.trend.reduce((sum, row) => sum + row.reports, 0), 3)
    assert.equal(seven.trend.reduce((sum, row) => sum + row.returns, 0), 1)
    assert.equal(seven.trend.reduce((sum, row) => sum + row.users, 0), 5)
    assert.equal(new Date(`${seven.trend[6].date}T00:00:00`).getTime() - new Date(`${seven.trend[0].date}T00:00:00`).getTime(), 6 * 86400000)

    const thirty = await scalar(db, 'select public.admin_dashboard_overview(30)')
    assert.equal(thirty.trend.length, 30)
    assert.equal(thirty.trend.reduce((sum, row) => sum + row.posts, 0), 5)
    assert.equal(thirty.trend.reduce((sum, row) => sum + row.lost, 0), 3)
    assert.equal(thirty.trend.reduce((sum, row) => sum + row.found, 0), 2)

    // Recent reports are newest first and carry the queue fields the screen uses.
    assert.equal(seven.recent_reports.length, 3)
    assert.equal(seven.recent_reports[0].status, 'submitted')
    assert.equal(seven.recent_reports[1].status, 'in_review')
    assert.equal(seven.recent_reports[2].status, 'resolved')
    assert.ok(seven.recent_reports[0].subject)
    assert.ok(seven.recent_reports[0].reporter_name)

    // Recent activity combines administrative actions with new users, posts and requests.
    const kinds = new Set(seven.recent_activity.map(item => item.kind))
    for (const kind of ['admin', 'user', 'post', 'claim']) assert.ok(kinds.has(kind), `missing activity kind ${kind}`)
    const audit = seven.recent_activity.find(item => item.kind === 'admin')
    assert.equal(audit.action, 'case_updated')
    assert.equal(audit.actor_name, 'Dash Admin')
    assert.equal(audit.detail, 'Dashboard audit fixture')

    await rejects(db.query('select public.admin_dashboard_overview(0)'), /Invalid date range/)
    await rejects(db.query('select public.admin_dashboard_overview(366)'), /Invalid date range/)

    console.log('Dashboard totals, recovery, trends, recent reports, activity and access checks passed.')
  } finally {
    await db.close()
  }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
