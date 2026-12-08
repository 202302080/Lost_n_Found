// Isolated checks for the administrator account directory. Never connects to a project.
const assert = require('node:assert/strict')
const { database, read, actor, admin, scalar } = require('./validate-schema.cjs')

const ids = {
  admin1: '50000000-0000-4000-8000-000000000001',
  admin2: '50000000-0000-4000-8000-000000000002',
  member: '50000000-0000-4000-8000-000000000003',
  outsider: '50000000-0000-4000-8000-000000000004',
  unverified: '50000000-0000-4000-8000-000000000005',
  suspended: '50000000-0000-4000-8000-000000000006',
}

const restrictionId = '50000000-0000-4000-8000-0000000000a1'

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
       values ($1,'owner.admin@cvsu.edu.ph',now(),'{"first_name":"Owner","last_name":"Admin"}'),
              ($2,'second.admin@cvsu.edu.ph',now(),'{"first_name":"Second","last_name":"Admin"}'),
              ($3,'member@cvsu.edu.ph',now(),'{"first_name":"Maria","last_name":"Member"}'),
              ($4,'outsider@cvsu.edu.ph',now(),'{"first_name":"Oscar","last_name":"Outsider"}'),
              ($5,'unverified@gmail.com',now(),'{"first_name":"Una","last_name":"Unverified"}'),
              ($6,'suspended@cvsu.edu.ph',now(),'{"first_name":"Sandy","last_name":"Suspended"}')`,
      [ids.admin1, ids.admin2, ids.member, ids.outsider, ids.unverified, ids.suspended],
    )
    await admin(db)
    await db.query('insert into private.admin_users(user_id) values ($1)', [ids.admin1])

    // Members and anonymous callers cannot use account management.
    await actor(db, ids.member)
    await rejects(db.query('select * from public.admin_search_users(null,null,0,25)'), /Admin access required/)
    await rejects(db.query('select public.admin_get_user($1)', [ids.member]), /Admin access required/)
    await rejects(db.query('select public.admin_grant_role($1)', [ids.member]), /Admin access required/)
    await rejects(db.query('select public.admin_revoke_role($1)', [ids.admin1]), /Admin access required/)

    // A verified CVSU account can be granted administrator access.
    await actor(db, ids.admin1)
    await db.query('select public.admin_grant_role($1)', [ids.admin2])
    await actor(db, ids.admin2)
    assert.equal(await scalar(db, 'select public.get_my_admin_status()'), true)

    // Grants reject ineligible and duplicate accounts.
    await actor(db, ids.admin1)
    await rejects(db.query('select public.admin_grant_role($1)', [ids.unverified]), /Only a confirmed @cvsu.edu.ph account/)
    await rejects(db.query('select public.admin_grant_role($1)', [ids.admin2]), /already an administrator/)
    await rejects(db.query('select public.admin_grant_role($1)', ['50000000-0000-4000-8000-0000000000ff']), /Account not found/)

    await admin(db)
    await db.query(`insert into private.account_restrictions(user_id, kind, reason)
      values ($1,'suspended','Suspended while the safety team reviews the account.')`, [ids.suspended])
    await actor(db, ids.admin1)
    await rejects(db.query('select public.admin_grant_role($1)', [ids.suspended]), /A suspended account cannot be an administrator/)

    // Search supports text, filters, paging and stable totals.
    const all = await db.query('select * from public.admin_search_users(null,null,0,25)')
    assert.equal(all.rows.length, 7)
    assert.equal(all.rows[0].total_count, 7)
    assert.ok(all.rows.every(row => typeof row.verified === 'boolean'))

    const byName = await db.query('select * from public.admin_search_users($1,null,0,25)', ['maria'])
    assert.equal(byName.rows.length, 1)
    assert.equal(byName.rows[0].id, ids.member)
    assert.equal(byName.rows[0].email, 'member@cvsu.edu.ph')

    const byFullName = await db.query('select * from public.admin_search_users($1,null,0,25)', ['Maria Member'])
    assert.equal(byFullName.rows.length, 1)
    assert.equal(byFullName.rows[0].id, ids.member)

    const byEmail = await db.query('select * from public.admin_search_users($1,null,0,25)', ['outsider@cvsu'])
    assert.equal(byEmail.rows.length, 1)
    assert.equal(byEmail.rows[0].id, ids.outsider)

    const admins = await db.query('select * from public.admin_search_users(null,$1,0,25)', ['admins'])
    assert.equal(admins.rows.length, 3)
    assert.ok(admins.rows.every(row => row.is_admin))

    const unverified = await db.query('select * from public.admin_search_users(null,$1,0,25)', ['unverified'])
    assert.equal(unverified.rows.length, 1)
    assert.equal(unverified.rows[0].id, ids.unverified)
    assert.equal(unverified.rows[0].verified, false)

    const suspended = await db.query('select * from public.admin_search_users(null,$1,0,25)', ['suspended'])
    assert.equal(suspended.rows.length, 1)
    assert.equal(suspended.rows[0].id, ids.suspended)
    assert.equal(suspended.rows[0].restriction_level, 'suspended')

    const pageOne = await db.query('select * from public.admin_search_users(null,null,0,2)')
    const pageTwo = await db.query('select * from public.admin_search_users(null,null,2,2)')
    assert.equal(pageOne.rows.length, 2)
    assert.equal(pageTwo.rows.length, 2)
    assert.equal(pageOne.rows[0].total_count, 7)
    assert.equal(pageTwo.rows[0].total_count, 7)
    assert.equal(new Set([...pageOne.rows, ...pageTwo.rows].map(row => row.id)).size, 4)
    await rejects(db.query('select * from public.admin_search_users(null,$1,0,25)', ['unknown']), /Invalid filter/)
    await rejects(db.query('select * from public.admin_search_users(null,null,-1,25)'), /Invalid offset/)

    // Account detail exposes the profile, restrictions, sessions and audit trail.
    await admin(db)
    await db.query(`insert into private.account_restrictions(id, user_id, kind, reason)
      values ($1,$2,'limited','Limited while the account verifies a handover.')`, [restrictionId, ids.member])
    await db.query(`insert into auth.sessions(id, user_id, user_agent, created_at, updated_at, not_after)
      values (gen_random_uuid(), $1, 'OpenCode test device', now(), now(), now() + interval '1 day')`, [ids.member])

    await actor(db, ids.admin1)
    const detail = await scalar(db, 'select public.admin_get_user($1)', [ids.member])
    assert.equal(detail.profile.first_name, 'Maria')
    assert.equal(detail.account.email, 'member@cvsu.edu.ph')
    assert.equal(detail.verified, true)
    assert.equal(detail.admin.active, false)
    assert.equal(detail.restriction_level, 'limited')
    assert.equal(detail.restrictions.length, 1)
    assert.equal(detail.restrictions[0].kind, 'limited')
    assert.equal(detail.counts.sessions, 1)
    assert.equal(detail.sessions[0].user_agent, 'OpenCode test device')

    const restricted = await db.query('select * from public.admin_search_users(null,$1,0,25)', ['restricted'])
    assert.equal(restricted.rows.length, 2)

    await db.query('select public.admin_lift_restriction($1,$2)', [restrictionId, 'Verified the handover.'])
    const lifted = await scalar(db, 'select public.admin_get_user($1)', [ids.member])
    assert.equal(lifted.restriction_level, 'none')
    assert.ok(lifted.restrictions[0].revoked_at)

    // Role revocation protects the caller and removes access immediately.
    await actor(db, ids.admin1)
    await rejects(db.query('select public.admin_revoke_role($1)', [ids.admin1]), /cannot revoke your own administrator access/)
    await rejects(db.query('select public.admin_revoke_role($1)', [ids.member]), /not an administrator/)
    await db.query('select public.admin_revoke_role($1)', [ids.admin2])
    await actor(db, ids.admin2)
    await rejects(db.query('select * from public.admin_search_users(null,null,0,25)'), /Admin access required/)

    await admin(db)
    assert.equal(await scalar(db, `select count(*)::int from private.admin_users where revoked_at is null`), 2)
    assert.equal(await scalar(db, `select count(*)::int from private.admin_audit_log where action='admin_granted' and entity_id=$1`, [ids.admin2]), 1)
    assert.equal(await scalar(db, `select count(*)::int from private.admin_audit_log where action='admin_revoked' and entity_id=$1`, [ids.admin2]), 1)

    // The only remaining administrator cannot revoke their own access.
    await actor(db, ids.admin1)
    await rejects(db.query('select public.admin_revoke_role($1)', [ids.admin1]), /cannot revoke your own administrator access/)

    // Revocation is scoped to the account, protects the current session, and audits admin actions.
    await admin(db)
    const currentSession = await scalar(db, "insert into auth.sessions(id,user_id,created_at,updated_at) values(gen_random_uuid(),$1,now(),now()) returning id", [ids.member])
    const otherSession = await scalar(db, "insert into auth.sessions(id,user_id,created_at,updated_at) values(gen_random_uuid(),$1,now(),now()) returning id", [ids.member])
    await db.query('insert into auth.refresh_tokens(id,session_id) values(gen_random_uuid(),$1)', [otherSession])
    await actor(db, ids.member)
    await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ session_id: currentSession })])
    await rejects(db.query('select public.revoke_my_session($1)', [currentSession]), /current session/)
    await rejects(db.query('select public.admin_revoke_sessions($1,null,$2)', [ids.member, 'Security review']), /Admin access required/)
    await db.query('select public.revoke_my_session($1)', [otherSession])
    await admin(db)
    assert.equal(await scalar(db, 'select count(*)::int from auth.refresh_tokens where session_id=$1', [otherSession]), 0)
    await actor(db, ids.admin1)
    await rejects(db.query('select public.admin_revoke_sessions($1,null,$2)', [ids.member, 'bad']), /reason/)
    assert.equal(await scalar(db, 'select public.admin_revoke_sessions($1,null,$2)', [ids.member, 'Security review']), 2)
    await admin(db)
    assert.equal(await scalar(db, "select count(*)::int from private.admin_audit_log where action='sessions_revoked' and entity_id=$1", [ids.member]), 1)
    console.log('Account search, filters, detail, role grants, revocations, restrictions, sessions and audit passed.')
  } finally {
    await db.close()
  }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
