// Isolated checks for the administrator audit log RPC. Never connects to a project.
const assert = require('node:assert/strict')
const { database, read, actor, admin } = require('./validate-schema.cjs')

const ids = {
  admin: '70000000-0000-4000-8000-000000000001',
  member: '70000000-0000-4000-8000-000000000002',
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
       values ($1,'audit.admin@cvsu.edu.ph',now(),'{"first_name":"Audit","last_name":"Admin"}'),
              ($2,'audit.member@cvsu.edu.ph',now(),'{"first_name":"Mia","last_name":"Member"}')`,
      [ids.admin, ids.member],
    )
    await admin(db)
    await db.query('insert into private.admin_users(user_id) values ($1)', [ids.admin])

    // Members cannot read the audit log.
    await actor(db, ids.member)
    await rejects(db.query('select * from public.admin_list_audit_log()'), /Admin access required/)

    // Seed three audit entries with different actions, entity types, and ages.
    await admin(db)
    await db.query(
      `insert into private.admin_audit_log (actor_id, action, entity_type, entity_id, detail, created_at)
       values
         ($1, 'account_restricted', 'user', $2, '{"reason":"Spamming reports","kind":"limited"}'::jsonb, now() - interval '1 hour'),
         ($1, 'content_hidden', 'post', gen_random_uuid(), '{"reason":"Inappropriate photo"}'::jsonb, now() - interval '5 days'),
         ($1, 'admin_granted', 'user', $2, '{"reason":"New moderator"}'::jsonb, now() - interval '45 days')`,
      [ids.admin, ids.member],
    )

    await actor(db, ids.admin)
    const all = await db.query('select * from public.admin_list_audit_log()')
    assert.equal(all.rows.length, 3)
    assert.equal(Number(all.rows[0].total_count), 3)
    assert.equal(all.rows[0].action, 'account_restricted')
    assert.equal(all.rows[0].actor_first_name, 'Audit')
    assert.equal(all.rows[0].actor_email, 'audit.admin@cvsu.edu.ph')

    // Filter by p_days.
    const recent30 = await db.query('select * from public.admin_list_audit_log(p_days => 30)')
    assert.equal(recent30.rows.length, 2)
    assert.equal(Number(recent30.rows[0].total_count), 2)

    // Filter by p_entity_type.
    const postOnly = await db.query("select * from public.admin_list_audit_log(p_entity_type => 'post')")
    assert.equal(postOnly.rows.length, 1)
    assert.equal(postOnly.rows[0].action, 'content_hidden')

    // Filter by p_action.
    const grantedOnly = await db.query("select * from public.admin_list_audit_log(p_action => 'admin_granted')")
    assert.equal(grantedOnly.rows.length, 1)

    // Filter by p_search (detail text).
    const searchReason = await db.query("select * from public.admin_list_audit_log(p_search => 'Spamming')")
    assert.equal(searchReason.rows.length, 1)
    assert.equal(searchReason.rows[0].action, 'account_restricted')

    // Pagination.
    const page1 = await db.query('select * from public.admin_list_audit_log(p_limit => 2, p_offset => 0)')
    const page2 = await db.query('select * from public.admin_list_audit_log(p_limit => 2, p_offset => 2)')
    assert.equal(page1.rows.length, 2)
    assert.equal(page2.rows.length, 1)
    assert.equal(Number(page2.rows[0].total_count), 3)

    console.log('Admin audit log checks passed.')
  } finally {
    await db.close()
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
