// Isolated checks for the administrator item and request directory. Never connects to a project.
const assert = require('node:assert/strict')
const { database, read, actor, admin, scalar } = require('./validate-schema.cjs')

const ids = {
  admin: '60000000-0000-4000-8000-000000000001',
  poster: '60000000-0000-4000-8000-000000000002',
  requester: '60000000-0000-4000-8000-000000000003',
  outsider: '60000000-0000-4000-8000-000000000004',
  member: '60000000-0000-4000-8000-000000000005',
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
       values ($1,'items.admin@cvsu.edu.ph',now(),'{"first_name":"Item","last_name":"Admin"}'),
              ($2,'items.poster@cvsu.edu.ph',now(),'{"first_name":"Poster","last_name":"Owner"}'),
              ($3,'items.requester@cvsu.edu.ph',now(),'{"first_name":"Rina","last_name":"Requester"}'),
              ($4,'items.outsider@cvsu.edu.ph',now(),'{"first_name":"Oscar","last_name":"Outsider"}'),
              ($5,'items.member@cvsu.edu.ph',now(),'{"first_name":"Mia","last_name":"Member"}')`,
      [ids.admin, ids.poster, ids.requester, ids.outsider, ids.member],
    )
    await admin(db)
    await db.query('insert into private.admin_users(user_id) values ($1)', [ids.admin])

    // Members cannot use the item or request directory.
    await actor(db, ids.member)
    await rejects(db.query('select * from public.admin_list_items()'), /Admin access required/)
    await rejects(db.query('select public.admin_get_item(gen_random_uuid())'), /Admin access required/)
    await rejects(db.query('select * from public.admin_get_item_contact(gen_random_uuid())'), /Admin access required/)
    await rejects(db.query('select public.admin_hide_item(gen_random_uuid(), \'Hidden for review\')'), /Admin access required/)
    await rejects(db.query('select public.admin_restore_item(gen_random_uuid(), \'Restored after review\')'), /Admin access required/)
    await rejects(db.query('select * from public.admin_list_claims()'), /Admin access required/)
    await rejects(db.query('select public.admin_get_claim(gen_random_uuid())'), /Admin access required/)
    await rejects(db.query('select public.admin_hide_claim_response(gen_random_uuid(), \'Hidden for review\')'), /Admin access required/)
    await rejects(db.query('select public.admin_restore_claim_response(gen_random_uuid(), \'Restored after review\')'), /Admin access required/)

    // Three items with different types, statuses and ages.
    await admin(db)
    const wallet = await scalar(db, `insert into public.posts(user_id,type,item,contact,messenger,location,description,image_paths)
      values ($1,'lost','Black Wallet','09171112222','Poster Messenger','Library','Distinctive leather wallet with a torn strap.',array[$2])
      returning id`, [ids.poster, `${ids.poster}/wallet.jpg`])
    const umbrella = await scalar(db, `insert into public.posts(user_id,type,item,contact,messenger,location,description,status)
      values ($1,'found','Blue Umbrella','09173334444','Poster Messenger','Gym','Folding umbrella with a wooden handle.','returned')
      returning id`, [ids.poster])
    const studentId = await scalar(db, `insert into public.posts(user_id,type,item,contact,messenger,location,description,created_at)
      values ($1,'lost','Student ID','09175556666','Poster Messenger','Gate','Plastic ID holder with no card inside.', now() - interval '10 days')
      returning id`, [ids.poster])

    const claimA = await scalar(db, `insert into public.post_claims(post_id,poster_id,requester_id,details,status)
      values ($1,$2,$3,'I lost this black wallet near the library.','pending') returning id`, [wallet, ids.poster, ids.requester])
    const claimB = await scalar(db, `insert into public.post_claims(post_id,poster_id,requester_id,details,status)
      values ($1,$2,$3,'This umbrella looks like the one I left at the gym.','accepted') returning id`, [umbrella, ids.poster, ids.outsider])
    const claimC = await scalar(db, `insert into public.post_claims(post_id,poster_id,requester_id,details,status,created_at)
      values ($1,$2,$3,'This might be my old student ID from last year.','rejected', now() - interval '10 days') returning id`, [studentId, ids.poster, ids.requester])
    await db.query(`insert into public.claim_messages(claim_id,sender_id,body)
      values ($1,$2,'Private conversation secret that must not leak.'),
             ($1,$3,'Another private message body.')`, [claimA, ids.poster, ids.requester])

    // A post report and a response report create moderation cases.
    await actor(db, ids.outsider)
    await db.query(`insert into public.post_reports(post_id,reason)
      values ($1,'This wallet post looks suspicious.')`, [wallet])
    await actor(db, ids.poster)
    await db.query(`select public.report_claim_content_categorized($1,null,'The response asked for a payment.','fraud')`, [claimA])
    await admin(db)
    const postCase = await scalar(db, `select id from private.moderation_cases where post_id=$1 and source_kind='post_report'`, [wallet])
    const chatCase = await scalar(db, `select id from private.moderation_cases where claim_id=$1 and source_kind='chat_report'`, [claimA])
    assert.ok(postCase && chatCase)

    await actor(db, ids.admin)

    // Item search, filters, totals and paging.
    let all = (await db.query('select * from public.admin_list_items()')).rows
    assert.equal(all.length, 3)
    assert.equal(all[0].total_count, 3)
    assert.ok(all.every(row => row.owner_name === 'Poster Owner'))

    const byItem = (await db.query('select * from public.admin_list_items($1,null,null,null,null,null,0,25)', ['wallet'])).rows
    assert.equal(byItem.length, 1); assert.equal(byItem[0].id, wallet)

    const byDescription = (await db.query('select * from public.admin_list_items($1,null,null,null,null,null,0,25)', ['wooden handle'])).rows
    assert.equal(byDescription.length, 1); assert.equal(byDescription[0].id, umbrella)

    const byOwnerEmail = (await db.query('select * from public.admin_list_items($1,null,null,null,null,null,0,25)', ['items.poster@cvsu'])).rows
    assert.equal(byOwnerEmail.length, 3)

    const found = (await db.query('select * from public.admin_list_items(null,$1,null,null,null,null,0,25)', ['found'])).rows
    assert.equal(found.length, 1); assert.equal(found[0].id, umbrella)

    const returned = (await db.query('select * from public.admin_list_items(null,null,$1,null,null,null,0,25)', ['returned'])).rows
    assert.equal(returned.length, 1); assert.equal(returned[0].id, umbrella)

    const reported = (await db.query('select * from public.admin_list_items(null,null,null,null,true,null,0,25)')).rows
    assert.equal(reported.length, 1); assert.equal(reported[0].id, wallet)
    assert.equal(reported[0].report_count, 2)

    const recent = (await db.query(`select * from public.admin_list_items(null,null,null,null,null,now() - interval '7 days',0,25)`)).rows
    assert.equal(recent.length, 2)

    const page = (await db.query('select * from public.admin_list_items(null,null,null,null,null,null,0,2)')).rows
    assert.equal(page.length, 2); assert.equal(page[0].total_count, 3)

    await rejects(db.query('select * from public.admin_list_items(null,\'other\',null,null,null,null,0,25)'), /Invalid type/)
    await rejects(db.query('select * from public.admin_list_items(null,null,\'hidden\',null,null,null,0,25)'), /Invalid status/)
    await rejects(db.query('select * from public.admin_list_items(null,null,null,null,null,null,-1,25)'), /Invalid offset/)
    await rejects(db.query('select * from public.admin_list_items(null,null,null,null,null,null,0,101)'), /Invalid limit/)

    // Item detail includes requests but never initial responses or conversation bodies.
    let detail = await scalar(db, 'select public.admin_get_item($1)', [wallet])
    assert.equal(detail.post.item, 'Black Wallet')
    assert.equal(detail.post.image_paths.length, 1)
    assert.equal(detail.owner.first_name, 'Poster')
    assert.equal(detail.counts.requests, 1)
    assert.equal(detail.counts.reports, 2)
    assert.equal(detail.counts.messages, 2)
    assert.equal(detail.requests.length, 1)
    assert.equal(detail.requests[0].id, claimA)
    assert.equal(detail.requests[0].details, undefined)
    assert.equal(detail.requests[0].message_count, 2)
    assert.ok(!JSON.stringify(detail).includes('Private conversation secret'))
    assert.ok(!JSON.stringify(detail).includes('I lost this black wallet'))
    assert.ok(detail.cases.some(item => item.id === postCase))
    assert.ok(detail.cases.some(item => item.id === chatCase))

    const contact = (await db.query('select * from public.admin_get_item_contact($1)', [wallet])).rows[0]
    assert.equal(contact.post_contact, '09171112222')
    assert.equal(contact.post_messenger, 'Poster Messenger')
    assert.equal(contact.owner_email, 'items.poster@cvsu.edu.ph')
    await admin(db)
    assert.equal(await scalar(db, `select count(*)::int from private.admin_audit_log where action='item_contact_viewed' and entity_type='post' and entity_id=$1`, [wallet]), 1)
    await actor(db, ids.admin)

    // Standalone item hide and restore use evidence, audit and notifications.
    await db.query('select public.admin_hide_item($1,$2)', [wallet, 'The item may be fraudulent.'])
    await admin(db)
    assert.ok(await scalar(db, 'select hidden_at from public.posts where id=$1', [wallet]))
    assert.equal(await scalar(db, `select count(*)::int from private.moderation_evidence where content_kind='post' and content_id=$1 and case_id is null and restored_at is null`, [wallet]), 1)
    assert.equal(await scalar(db, `select count(*)::int from public.notifications where recipient_id=$1 and kind='content_hidden'`, [ids.poster]), 1)
    assert.equal(await scalar(db, `select count(*)::int from private.admin_audit_log where action='content_hidden' and entity_type='post' and entity_id=$1`, [wallet]), 1)
    await actor(db, ids.admin)
    const hiddenItems = (await db.query('select * from public.admin_list_items(null,null,null,true,null,null,0,25)')).rows
    assert.equal(hiddenItems.length, 1); assert.equal(hiddenItems[0].id, wallet)
    await rejects(db.query('select public.admin_hide_item($1,$2)', [wallet, 'Hide it again.']), /already hidden/)

    await db.query('select public.admin_restore_item($1,$2)', [wallet, 'The report was mistaken.'])
    await admin(db)
    assert.equal(await scalar(db, 'select hidden_at from public.posts where id=$1', [wallet]), null)
    assert.equal(await scalar(db, `select count(*)::int from public.notifications where recipient_id=$1 and kind='content_restored'`, [ids.poster]), 1)
    assert.equal(await scalar(db, `select count(*)::int from private.moderation_evidence where content_kind='post' and content_id=$1 and restored_at is not null`, [wallet]), 1)
    await rejects(db.query('select public.admin_restore_item($1,$2)', [wallet, 'Restore it again.']), /not hidden/)

    // A case-screen hide can be restored from the item screen and the reverse.
    await actor(db, ids.admin)
    await db.query('select public.admin_hide_content($1,$2)', [postCase, 'Hidden from the case screen.'])
    await db.query('select public.admin_restore_item($1,$2)', [wallet, 'Restored from the item screen.'])
    await admin(db)
    assert.equal(await scalar(db, 'select hidden_at from public.posts where id=$1', [wallet]), null)

    await actor(db, ids.admin)
    await db.query('select public.admin_hide_item($1,$2)', [wallet, 'Hidden from the item screen.'])
    await db.query('select public.admin_restore_content($1,$2)', [postCase, 'Restored from the case screen.'])
    await admin(db)
    assert.equal(await scalar(db, 'select hidden_at from public.posts where id=$1', [wallet]), null)

    // Request search, filters and paging.
    await actor(db, ids.admin)
    const claims = (await db.query('select * from public.admin_list_claims()')).rows
    assert.equal(claims.length, 3)
    assert.equal(claims[0].total_count, 3)

    const claimByItem = (await db.query('select * from public.admin_list_claims($1,null,null,null,null,0,25)', ['wallet'])).rows
    assert.equal(claimByItem.length, 1); assert.equal(claimByItem[0].id, claimA)

    const claimByRequester = (await db.query('select * from public.admin_list_claims($1,null,null,null,null,0,25)', ['Rina'])).rows
    assert.equal(claimByRequester.length, 2)

    const pending = (await db.query('select * from public.admin_list_claims(null,$1,null,null,null,0,25)', ['pending'])).rows
    assert.equal(pending.length, 1); assert.equal(pending[0].id, claimA)
    const accepted = (await db.query('select * from public.admin_list_claims(null,$1,null,null,null,0,25)', ['accepted'])).rows
    assert.equal(accepted.length, 1); assert.equal(accepted[0].id, claimB)
    const rejected = (await db.query('select * from public.admin_list_claims(null,$1,null,null,null,0,25)', ['rejected'])).rows
    assert.equal(rejected.length, 1); assert.equal(rejected[0].id, claimC)

    const claimReported = (await db.query('select * from public.admin_list_claims(null,null,null,true,null,0,25)')).rows
    assert.equal(claimReported.length, 1); assert.equal(claimReported[0].id, claimA)
    assert.equal(claimReported[0].report_count, 1)

    const claimRecent = (await db.query(`select * from public.admin_list_claims(null,null,null,null,now() - interval '7 days',0,25)`)).rows
    assert.equal(claimRecent.length, 2)

    const claimPage = (await db.query('select * from public.admin_list_claims(null,null,null,null,null,0,2)')).rows
    assert.equal(claimPage.length, 2); assert.equal(claimPage[0].total_count, 3)

    await rejects(db.query('select * from public.admin_list_claims(null,\'unknown\',null,null,null,0,25)'), /Invalid status/)
    await rejects(db.query('select * from public.admin_list_claims(null,null,null,null,null,0,101)'), /Invalid limit/)

    // Request detail shows metadata and participants, never private request text.
    detail = await scalar(db, 'select public.admin_get_claim($1)', [claimA])
    assert.equal(detail.claim.details, null)
    assert.equal(detail.claim.hidden_original_details, undefined)
    assert.equal(detail.post.item, 'Black Wallet')
    assert.equal(detail.poster.first_name, 'Poster')
    assert.equal(detail.requester.first_name, 'Rina')
    assert.equal(detail.claim.message_count, 2)
    assert.ok(detail.claim.last_message_at)
    assert.equal(detail.handover.has_code, false)
    assert.ok(!JSON.stringify(detail).includes('I lost this black wallet'))
    assert.ok(!JSON.stringify(detail).includes('Private conversation secret'))
    assert.ok(!JSON.stringify(detail).includes('Another private message body'))
    assert.ok(detail.cases.some(item => item.id === chatCase))

    // Standard request-response hide and restore.
    await db.query('select public.admin_hide_claim_response($1,$2)', [claimA, 'The response may be fraudulent.'])
    await admin(db)
    assert.ok(await scalar(db, 'select details_hidden_at from public.post_claims where id=$1', [claimA]))
    assert.equal(await scalar(db, 'select details from public.post_claims where id=$1', [claimA]), '[Content hidden by an administrator]')
    assert.equal(await scalar(db, `select count(*)::int from public.notifications where recipient_id=$1 and claim_id=$2 and kind='content_hidden'`, [ids.requester, claimA]), 1)
    await actor(db, ids.admin)
    const hiddenClaims = (await db.query('select * from public.admin_list_claims(null,null,true,null,null,0,25)')).rows
    assert.equal(hiddenClaims.length, 1); assert.equal(hiddenClaims[0].id, claimA)
    detail = await scalar(db, 'select public.admin_get_claim($1)', [claimA])
    assert.equal(detail.claim.hidden_original_details, undefined)
    assert.ok(!JSON.stringify(detail).includes('I lost this black wallet'))
    await rejects(db.query('select public.admin_hide_claim_response($1,$2)', [claimA, 'Hide it again.']), /already hidden/)

    await db.query('select public.admin_restore_claim_response($1,$2)', [claimA, 'The report was mistaken.'])
    await admin(db)
    assert.equal(await scalar(db, 'select details from public.post_claims where id=$1', [claimA]), 'I lost this black wallet near the library.')
    assert.equal(await scalar(db, 'select details_hidden_at from public.post_claims where id=$1', [claimA]), null)
    assert.equal(await scalar(db, `select count(*)::int from public.notifications where recipient_id=$1 and claim_id=$2 and kind='content_restored'`, [ids.requester, claimA]), 1)
    await rejects(db.query('select public.admin_restore_claim_response($1,$2)', [claimA, 'Restore it again.']), /not hidden/)

    // Request responses also restore across the case and request screens.
    await actor(db, ids.admin)
    await db.query('select public.admin_hide_content($1,$2)', [chatCase, 'Hidden from the case screen.'])
    await db.query('select public.admin_restore_claim_response($1,$2)', [claimA, 'Restored from the request screen.'])
    await admin(db)
    assert.equal(await scalar(db, 'select details_hidden_at from public.post_claims where id=$1', [claimA]), null)

    await actor(db, ids.admin)
    await db.query('select public.admin_hide_claim_response($1,$2)', [claimA, 'Hidden from the request screen.'])
    await db.query('select public.admin_restore_content($1,$2)', [chatCase, 'Restored from the case screen.'])
    await admin(db)
    assert.equal(await scalar(db, 'select details_hidden_at from public.post_claims where id=$1', [claimA]), null)

    assert.equal(await scalar(db, `select count(*)::int from private.admin_audit_log where action='content_hidden' and entity_type='claim' and entity_id=$1`, [claimA]), 2)
    assert.equal(await scalar(db, `select count(*)::int from private.admin_audit_log where action='content_restored' and entity_type='claim' and entity_id=$1`, [claimA]), 2)

    console.log('Item and request search, filters, detail privacy, contact audit, hide/restore evidence, notifications and cross-screen restoration passed.')
  } finally {
    await db.close()
  }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
