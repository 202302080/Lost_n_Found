// Isolated checks for the administrator audit log. Never connects to a project.
const assert = require('node:assert/strict')
const { database, read, actor, admin } = require('./validate-schema.cjs')

const ids = {
  admin: '70000000-0000-4000-8000-000000000001',
  member: '70000000-0000-4000-8000-000000000002',
  post: '70000000-0000-4000-8000-000000000010',
  case: '70000000-0000-4000-8000-000000000011',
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

    // Members cannot read audit rows or filter options.
    await actor(db, ids.member)
    await rejects(db.query('select * from public.admin_list_audit_log()'), /Admin access required/)
    await rejects(db.query('select public.admin_get_audit_filter_options()'), /Admin access required/)

    // Seed realistic rows: stored entity types, a case, and a system action.
    await admin(db)
    await db.query(
      `insert into private.admin_audit_log (actor_id, action, entity_type, entity_id, case_id, detail, created_at)
       values
         ($1, 'account_restricted', 'profile', $2, null, '{"reason":"Spamming reports","kind":"limited"}'::jsonb, now() - interval '1 hour'),
         ($1, 'content_hidden', 'post', $3, null, '{"reason":"Inappropriate photo"}'::jsonb, now() - interval '5 days'),
         ($1, 'admin_granted', 'profile', $2, null, '{"email":"audit.member@cvsu.edu.ph"}'::jsonb, now() - interval '45 days'),
         (null, 'case_updated', 'moderation_case', $4, $4, '{"from_status":"submitted","to_status":"resolved","reason":"Resolved after review"}'::jsonb, now() - interval '2 days')`,
      [ids.admin, ids.member, ids.post, ids.case],
    )

    await actor(db, ids.admin)
    const all = await db.query('select * from public.admin_list_audit_log()')
    assert.equal(all.rows.length, 4)
    assert.equal(Number(all.rows[0].total_count), 4)
    assert.equal(all.rows[0].action, 'account_restricted')
    assert.equal(all.rows[0].actor_first_name, 'Audit')
    assert.equal(all.rows[0].actor_email, 'audit.admin@cvsu.edu.ph')
    assert.equal(all.rows[3].action, 'admin_granted')
    assert.equal(all.rows[1].action, 'case_updated')
    assert.equal(all.rows[1].actor_first_name, null)
    assert.equal(all.rows[1].actor_email, null)

    // Date range.
    const recent30 = await db.query('select * from public.admin_list_audit_log(p_days => 30)')
    assert.equal(recent30.rows.length, 3)
    assert.equal(Number(recent30.rows[0].total_count), 3)
    const recent1 = await db.query('select * from public.admin_list_audit_log(p_days => 1)')
    assert.equal(recent1.rows.length, 1)
    assert.equal(recent1.rows[0].action, 'account_restricted')

    // Target-type, actor, case and single-record filters.
    const profileOnly = await db.query("select * from public.admin_list_audit_log(p_entity_type => 'profile')")
    assert.equal(profileOnly.rows.length, 2)
    const postOnly = await db.query("select * from public.admin_list_audit_log(p_entity_type => 'post')")
    assert.equal(postOnly.rows.length, 1)
    assert.equal(postOnly.rows[0].action, 'content_hidden')
    const byActor = await db.query('select * from public.admin_list_audit_log(p_actor_id => $1)', [ids.admin])
    assert.equal(byActor.rows.length, 3)
    const byCase = await db.query('select * from public.admin_list_audit_log(p_case_id => $1)', [ids.case])
    assert.equal(byCase.rows.length, 1)
    assert.equal(byCase.rows[0].action, 'case_updated')
    const byEntity = await db.query('select * from public.admin_list_audit_log(p_entity_id => $1)', [ids.post])
    assert.equal(byEntity.rows.length, 1)
    assert.equal(byEntity.rows[0].action, 'content_hidden')

    // Action filter.
    const grantedOnly = await db.query("select * from public.admin_list_audit_log(p_action => 'admin_granted')")
    assert.equal(grantedOnly.rows.length, 1)

    // Search actor name/email, action, entity type, target IDs and detail text.
    const searchReason = await db.query("select * from public.admin_list_audit_log(p_search => 'Spamming')")
    assert.equal(searchReason.rows.length, 1)
    assert.equal(searchReason.rows[0].action, 'account_restricted')
    const searchEmail = await db.query("select * from public.admin_list_audit_log(p_search => 'audit.admin@cvsu')")
    assert.equal(searchEmail.rows.length, 3)
    const searchName = await db.query("select * from public.admin_list_audit_log(p_search => 'Audit Admin')")
    assert.equal(searchName.rows.length, 3)
    const searchAction = await db.query("select * from public.admin_list_audit_log(p_search => 'admin_granted')")
    assert.equal(searchAction.rows.length, 1)
    const searchEntity = await db.query("select * from public.admin_list_audit_log(p_search => 'moderation_case')")
    assert.equal(searchEntity.rows.length, 1)
    const searchEntityId = await db.query('select * from public.admin_list_audit_log(p_search => $1)', [ids.post])
    assert.equal(searchEntityId.rows.length, 1)
    const searchCaseId = await db.query('select * from public.admin_list_audit_log(p_search => $1)', [ids.case])
    assert.equal(searchCaseId.rows.length, 1)

    // Combined filters.
    const combined = await db.query(
      "select * from public.admin_list_audit_log(p_entity_type => 'profile', p_actor_id => $1, p_days => 7)",
      [ids.admin],
    )
    assert.equal(combined.rows.length, 1)
    assert.equal(combined.rows[0].action, 'account_restricted')

    // Pagination and totals.
    const page1 = await db.query('select * from public.admin_list_audit_log(p_limit => 2, p_offset => 0)')
    const page2 = await db.query('select * from public.admin_list_audit_log(p_limit => 2, p_offset => 2)')
    assert.equal(page1.rows.length, 2)
    assert.equal(page2.rows.length, 2)
    assert.equal(Number(page2.rows[0].total_count), 4)

    // Validation matches the other administrator directories.
    await rejects(db.query('select * from public.admin_list_audit_log(p_limit => 0)'), /Invalid limit/)
    await rejects(db.query('select * from public.admin_list_audit_log(p_limit => 101)'), /Invalid limit/)
    await rejects(db.query('select * from public.admin_list_audit_log(p_offset => -1)'), /Invalid offset/)
    await rejects(db.query('select * from public.admin_list_audit_log(p_days => 0)'), /Invalid date range/)
    await rejects(db.query('select * from public.admin_list_audit_log(p_days => 366)'), /Invalid date range/)
    await rejects(
      db.query('select * from public.admin_list_audit_log(p_search => $1)', ['x'.repeat(101)]),
      /Search is too long/,
    )

    // Filter options come from the stored rows, not a hard-coded list.
    const options = await db.query('select public.admin_get_audit_filter_options() as value')
    const values = options.rows[0].value
    assert.equal(values.actions.length, 4)
    assert.equal(values.entity_types.length, 3)
    const actions = Object.fromEntries(values.actions.map(item => [item.value, Number(item.count)]))
    const types = Object.fromEntries(values.entity_types.map(item => [item.value, Number(item.count)]))
    assert.equal(actions.account_restricted, 1)
    assert.equal(actions.content_hidden, 1)
    assert.equal(actions.admin_granted, 1)
    assert.equal(actions.case_updated, 1)
    assert.equal(types.profile, 2)
    assert.equal(types.post, 1)
    assert.equal(types.moderation_case, 1)

    // Legacy entity aliases stay readable without rewriting stored rows.
    await admin(db)
    await db.query(
      `insert into private.admin_audit_log (actor_id, action, entity_type, entity_id, detail, created_at)
       values ($1, 'admin_revoked', 'user', $2, '{"reason":"Legacy alias row"}'::jsonb, now() - interval '3 hours')`,
      [ids.admin, ids.member],
    )
    await actor(db, ids.admin)
    const aliasProfile = await db.query("select * from public.admin_list_audit_log(p_entity_type => 'profile')")
    const aliasUser = await db.query("select * from public.admin_list_audit_log(p_entity_type => 'user')")
    assert.equal(aliasProfile.rows.length, 3)
    assert.equal(aliasUser.rows.length, 3)

    // The old six-argument overload must not survive the upgrade.
    const overloads = await db.query(
      `select count(*)::int as count
       from pg_proc p
       join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public'
         and p.proname = 'admin_list_audit_log'
         and pg_get_function_identity_arguments(p.oid) = 'text, text, text, integer, integer, integer'`,
    )
    assert.equal(overloads.rows[0].count, 0)
    const current = await db.query(
      `select count(*)::int as count
       from pg_proc p
       join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname = 'admin_list_audit_log'`,
    )
    assert.equal(current.rows[0].count, 1)

    console.log('Admin audit filters, search, options, paging, validation and access checks passed.')
  } finally {
    await db.close()
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
