// Isolated checks for administrator moderation. Never connects to a project.
const assert = require('node:assert/strict')
const { database, read, actor, admin, scalar } = require('./validate-schema.cjs')

const ids = {
  poster: '30000000-0000-4000-8000-000000000001',
  requester: '30000000-0000-4000-8000-000000000002',
  outsider: '30000000-0000-4000-8000-000000000003',
  admin: '30000000-0000-4000-8000-000000000004',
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
       values ($1,'poster@cvsu.edu.ph',now(),'{"first_name":"Poster","last_name":"Account"}'),
              ($2,'requester@cvsu.edu.ph',now(),'{"first_name":"Requester","last_name":"Account"}'),
              ($3,'outsider@cvsu.edu.ph',now(),'{"first_name":"Outsider","last_name":"Account"}'),
              ($4,'testadmin@cvsu.edu.ph',now(),'{"first_name":"Admin","last_name":"Account"}')`,
      [ids.poster, ids.requester, ids.outsider, ids.admin],
    )
    await admin(db)
    await db.query('insert into private.admin_users(user_id) values ($1)', [ids.admin])
    await db.query(
      `insert into private.profile_contact(user_id,contact,messenger)
       values ($1,'09170000001','Poster Messenger'),
              ($2,'09170000002','Requester Messenger')`,
      [ids.poster, ids.requester],
    )

    // Only a seeded account with a verified CVSU email is an administrator.
    await actor(db, ids.admin)
    assert.equal(await scalar(db, 'select public.get_my_admin_status()'), true)
    await actor(db, ids.poster)
    assert.equal(await scalar(db, 'select public.get_my_admin_status()'), false)
    await actor(db, ids.outsider)
    await rejects(db.query('select * from public.admin_list_cases()'), /Admin access required/)
    await rejects(db.query('select * from public.admin_list_cases_by_category()'), /Admin access required/)
    await rejects(db.query('select * from public.admin_add_note(gen_random_uuid(),\'note\')'), /Admin access required/)

    // Build an accepted request and report the requester's initial response.
    await actor(db, ids.poster)
    const post = await scalar(db, `insert into public.posts(type,item,contact,messenger,location,description,latitude,longitude)
      values ('found','Wallet','09111111111','Poster account','Campus','Black wallet',14.2005,120.882) returning id`)
    await actor(db, ids.requester)
    const claim = await scalar(db, `select public.create_post_claim_with_contact($1,'A distinctive black wallet','09222222222','Requester account')`, [post])
    await actor(db, ids.poster)
    await db.query(`select public.transition_post_claim($1,'accept')`, [claim])
    const chatReport = await scalar(db, `select public.report_claim_content_categorized($1,null,'The response asked for a payment.','fraud')`, [claim])

    await actor(db, ids.admin)
    let cases = (await db.query('select * from public.admin_list_cases()')).rows
    assert.equal(cases.length, 1)
    assert.equal(cases[0].source_kind, 'chat_report')
    assert.equal(cases[0].status, 'submitted')
    assert.equal(cases[0].reporter_name, 'Poster Account')
    assert.equal(cases[0].category, 'fraud')
    const caseId = cases[0].id
    assert.equal(await scalar(db, 'select count(*)::int from public.notifications where recipient_id=$1 and kind=$2 and case_id=$3', [ids.admin, 'moderation_case_created', caseId]), 1)

    const detail = await scalar(db, 'select public.admin_get_case($1)', [caseId])
    assert.equal(detail.case.id, caseId)
    assert.equal(detail.source.kind, 'chat_report')
    assert.equal(detail.source.content_kind, 'initial_response')
    assert.equal(detail.source.content_snapshot, null, 'private opening response text must not be exposed to admins')
    assert.equal(detail.comments.length, 0)
    assert.equal(detail.claim.id, claim)

    const contact = (await db.query('select * from public.admin_get_case_contact($1)', [caseId])).rows[0]
    assert.equal(contact.reporter_contact, '09170000001')
    assert.equal(contact.reporter_messenger, 'Poster Messenger')
    assert.equal(contact.reported_contact, '09170000002')
    assert.equal(contact.reported_messenger, 'Requester Messenger')
    await admin(db)
    assert.equal(await scalar(db, 'select count(*)::int from private.admin_audit_log where case_id=$1 and action=$2', [caseId, 'case_contact_viewed']), 1)
    await actor(db, ids.admin)

    // Without a saved profile contact, fall back to the contact supplied with the request.
    await admin(db)
    await db.query('delete from private.profile_contact where user_id=$1', [ids.requester])
    await actor(db, ids.admin)
    const fallbackContact = (await db.query('select * from public.admin_get_case_contact($1)', [caseId])).rows[0]
    assert.equal(fallbackContact.reporter_contact, '09170000001')
    assert.equal(fallbackContact.reported_contact, '09222222222')
    assert.equal(fallbackContact.reported_messenger, 'Requester account')

    await db.query('select public.admin_add_note($1,$2)', [caseId, 'Internal note for the next administrator.'])
    await db.query('select public.admin_reply_reporter($1,$2)', [caseId, 'Thank you. We are reviewing this report.'])
    await actor(db, ids.poster)
    let reports = (await db.query('select * from public.list_my_reports(0)')).rows
    assert.equal(reports.length, 1)
    assert.equal(reports[0].source_kind, 'chat_report')
    assert.equal(reports[0].status, 'submitted')
    assert.equal(reports[0].reply, 'Thank you. We are reviewing this report.')
    assert.equal(await scalar(db, 'select count(*)::int from public.notifications where recipient_id=$1 and kind=$2 and case_id=$3', [ids.poster, 'report_reply', caseId]), 1)

    await actor(db, ids.admin)
    const inReview = await scalar(db, 'select public.admin_update_case($1,$2,$3,$4,$5,$6)', [caseId, 0, 'in_review', null, 'high', 'Checking the conversation.'])
    assert.equal(inReview.case.status, 'in_review')
    assert.equal(inReview.case.priority, 'high')
    assert.equal(inReview.case.version, 1)
    await rejects(db.query('select public.admin_update_case($1,$2,$3,$4,$5,$6)', [caseId, 0, 'resolved', 'no_action', null, null]), /CASE_CONFLICT/)
    const resolved = await scalar(db, 'select public.admin_update_case($1,$2,$3,$4,$5,$6)', [caseId, 1, 'resolved', 'information_provided', null, 'The request was legitimate.'])
    assert.equal(resolved.case.status, 'resolved')
    assert.equal(resolved.case.outcome, 'information_provided')
    assert.ok(resolved.case.resolved_at)
    await admin(db)
    assert.equal(await scalar(db, 'select review_status from public.chat_reports where id=$1', [chatReport]), 'resolved')
    await actor(db, ids.admin)
    await actor(db, ids.poster)
    const resolvedReport = (await db.query('select * from public.list_my_reports(0)')).rows[0]
    assert.equal(resolvedReport.status, 'resolved')
    assert.equal(resolvedReport.reply, 'Your report was reviewed and resolved with the requested information.')
    // Priority-only updates must not overwrite the auto-generated reporter reply.
    await actor(db, ids.admin)
    await db.query('select public.admin_update_case($1,$2,$3,$4,$5,$6)', [caseId, 2, null, null, 'urgent', 'Internal priority change.'])
    await actor(db, ids.poster)
    assert.equal((await db.query('select * from public.list_my_reports(0)')).rows[0].reply, 'Your report was reviewed and resolved with the requested information.')
    // The reporter is told about each status change (in review, then resolved).
    assert.equal(await scalar(db, 'select count(*)::int from public.notifications where recipient_id=$1 and kind=$2 and case_id=$3', [ids.poster, 'report_status_changed', caseId]), 2)
    await actor(db, ids.admin)

    // Post reports enter the same queue and hidden posts leave normal reads.
    await actor(db, ids.requester)
    await db.query('insert into public.post_reports(post_id,reason,category) values($1,$2,$3)', [post, 'The description includes a suspicious link.', 'spam'])
    await admin(db)
    const postReport = await scalar(db, 'select id from public.post_reports where post_id=$1 and reporter_id=$2', [post, ids.requester])
    await actor(db, ids.admin)
    const filteredCases = (await db.query("select * from public.admin_list_cases_by_category(null,null,null,0,30,'spam')")).rows
    assert.equal(filteredCases.length, 1)
    assert.equal(filteredCases[0].category, 'spam')
    assert.equal((await db.query("select * from public.admin_list_cases_by_category(null,'post_report',null,0,30,'fraud')")).rows.length, 0)
    await rejects(db.query("select * from public.admin_list_cases_by_category(null,null,null,0,30,'invalid')"), /Invalid category/)
    const postCase = (await db.query('select * from public.admin_list_cases(null,$1)', ['post_report'])).rows[0]
    assert.equal((await scalar(db, 'select public.admin_get_case($1)', [postCase.id])).source.category, 'spam')
    assert.equal(postCase.source_kind, 'post_report')
    await admin(db)
    assert.equal(await scalar(db, 'select count(*)::int from private.moderation_cases where post_report_id=$1', [postReport]), 1)
    await actor(db, ids.admin)
    await db.query('select public.admin_hide_content($1,$2)', [postCase.id, 'Hidden while the report is reviewed.'])
    await admin(db)
    assert.ok(await scalar(db, 'select hidden_at from public.posts where id=$1', [post]))
    assert.equal(await scalar(db, 'select count(*)::int from public.notifications where recipient_id=$1 and kind=$2', [ids.poster, 'content_hidden']), 1, 'the post owner must be notified when a post is hidden')
    await actor(db, ids.outsider)
    assert.equal((await db.query('select id from public.posts where id=$1', [post])).rows.length, 0)
    await actor(db, ids.poster)
    assert.equal((await db.query('select id from public.posts where id=$1', [post])).rows.length, 1)
    await actor(db, ids.requester)
    assert.equal((await db.query('select id from public.posts where id=$1', [post])).rows.length, 1)
    assert.equal((await db.query('select * from public.list_my_reports(0)')).rows[0].reply, 'An administrator hid the reported content after reviewing your report.')
    await rejects(db.query(`select public.create_post_claim_with_contact($1,'A distinctive black wallet','09222222222','Requester account')`, [post]), /no longer active/)
    await actor(db, ids.admin)
    const hiddenDetail = await scalar(db, 'select public.admin_get_case($1)', [postCase.id])
    assert.ok(hiddenDetail.source.post.hidden_at)
    await db.query('select public.admin_restore_content($1,$2)', [postCase.id, 'The report did not break the rules.'])
    await admin(db)
    assert.equal(await scalar(db, 'select hidden_at from public.posts where id=$1', [post]), null)
    assert.equal(await scalar(db, 'select count(*)::int from public.notifications where recipient_id=$1 and kind=$2', [ids.poster, 'content_restored']), 1, 'the post owner must be notified when a post is restored')
    await actor(db, ids.requester)
    assert.equal((await db.query('select * from public.list_my_reports(0)')).rows[0].reply, 'An administrator restored the reported content after reviewing your report.')
    assert.equal(await scalar(db, 'select count(*)::int from public.notifications where recipient_id=$1 and kind=$2 and case_id=$3', [ids.requester, 'report_reply', postCase.id]), 2)
    await actor(db, ids.outsider)
    assert.equal((await db.query('select id from public.posts where id=$1', [post])).rows.length, 1)

    // A reported private message is visible to admins in its case, but other
    // chat remains private because admins have no conversation read path.
    await actor(db, ids.poster)
    const messageId = await scalar(db, `select public.send_claim_message($1,$2)`, [claim, 'This is the specific message being reported.'])
    await actor(db, ids.requester)
    await db.query(`select public.report_claim_content_categorized($1,$2,'This message is abusive.','harassment')`, [claim, messageId])
    await actor(db, ids.admin)
    const messageCase = (await db.query("select * from public.admin_list_cases(null,'chat_report')")).rows.find(row => row.content_kind === 'message')
    assert.ok(messageCase, 'expected a reported-message case')
    const messageDetail = await scalar(db, 'select public.admin_get_case($1)', [messageCase.id])
    assert.equal(messageDetail.source.content_kind, 'message')
    assert.equal(messageDetail.source.content_snapshot, 'This is the specific message being reported.')

    // A hidden initial response notifies its requester and links to the request.
    await actor(db, ids.admin)
    await db.query('select public.admin_hide_content($1,$2)', [caseId, 'Hiding the reported response for review.'])
    await admin(db)
    assert.equal(await scalar(db, 'select count(*)::int from public.notifications where recipient_id=$1 and kind=$2 and claim_id=$3', [ids.requester, 'content_hidden', claim]), 1)
    await actor(db, ids.admin)
    await db.query('select public.admin_restore_content($1,$2)', [caseId, 'Restoring the response after review.'])
    await admin(db)
    assert.equal(await scalar(db, 'select count(*)::int from public.notifications where recipient_id=$1 and kind=$2 and claim_id=$3', [ids.requester, 'content_restored', claim]), 1)

    // Appeals use the same queue but have no reportable content to hide.
    await actor(db, ids.requester)
    await db.query('select public.request_handover_review($1,$2)', [claim, 'The poster will not answer messages about the handover.'])
    await actor(db, ids.admin)
    const appealCase = (await db.query('select * from public.admin_list_cases(null,$1)', ['handover_appeal'])).rows[0]
    await rejects(db.query('select public.admin_hide_content($1,$2)', [appealCase.id, 'No content to hide here.']), /no reportable content/)
    const related = await scalar(db, 'select public.admin_get_case($1)', [caseId])
    assert.ok(related.related.some(item => item.id === appealCase.id))

    // Restrictions are enforced by policies and the write RPCs. Limited
    // restrictions may carry an end date.
    const limitedEndsAt = new Date(Date.now() + 86400000).toISOString()
    await db.query('select public.admin_restrict_account($1,$2,$3,$4)', [ids.requester, 'limited', 'Repeated abusive messages.', limitedEndsAt])
    await admin(db)
    assert.equal(await scalar(db, `select count(*)::int from public.notifications where recipient_id=$1 and kind='account_restricted'`, [ids.requester]), 1, 'a limited account must be notified')
    await actor(db, ids.requester)
    const limitedStatus = (await db.query('select * from public.get_my_account_status()')).rows[0]
    assert.equal(limitedStatus.restriction_level, 'limited')
    assert.equal(new Date(limitedStatus.ends_at).toISOString(), limitedEndsAt, 'a limited restriction must expose its end date')
    await rejects(db.query(`insert into public.posts(type,item,contact,messenger,location,description,latitude,longitude)
      values ('lost','Keys','09111111111','Requester account','Campus','A keyring',14.2005,120.882)`), /row-level security|permission denied/)
    await actor(db, ids.poster)
    const sparePost = await scalar(db, `insert into public.posts(type,item,contact,messenger,location,description,latitude,longitude)
      values ('found','Bag','09111111111','Poster account','Campus','A blue bag',14.2005,120.882) returning id`)
    await actor(db, ids.requester)
    await rejects(db.query(`select public.create_post_claim_with_contact($1,'I think this is my bag','09222222222','Requester account')`, [sparePost]), /restricted from creating requests/)
    await rejects(db.query('select public.request_handover_review($1,$2)', [claim, 'Please review this handover because it cannot continue.']), /restricted from submitting review requests/)

    await actor(db, ids.admin)
    const restrictions = (await db.query('select * from public.admin_list_user_restrictions($1)', [ids.requester])).rows
    assert.equal(restrictions.length, 1)
    assert.equal(restrictions[0].kind, 'limited')
    assert.equal(restrictions[0].revoked_at, null)
    assert.equal(new Date(restrictions[0].ends_at).toISOString(), limitedEndsAt)
    await db.query('select public.admin_lift_restriction($1,$2)', [restrictions[0].id, 'The restriction was lifted after review.'])
    await admin(db)
    assert.equal(await scalar(db, `select count(*)::int from public.notifications where recipient_id=$1 and kind='account_restriction_lifted'`, [ids.requester]), 1, 'lifting a restriction must notify the account')
    await actor(db, ids.requester)
    assert.equal(await scalar(db, 'select restriction_level from public.get_my_account_status()'), 'none')
    await db.query(`insert into public.posts(type,item,contact,messenger,location,description,latitude,longitude)
      values ('lost','Keys','09111111111','Requester account','Campus','A keyring',14.2005,120.882)`)

    // Warnings notify the account but do not limit it.
    await actor(db, ids.admin)
    await db.query('select public.admin_restrict_account($1,$2,$3,$4)', [ids.outsider, 'warning', 'First warning about account behaviour.', null])
    await admin(db)
    assert.equal(await scalar(db, `select count(*)::int from public.notifications where recipient_id=$1 and kind='account_warned'`, [ids.outsider]), 1, 'a warning must notify the account')
    assert.equal(await scalar(db, `select count(*)::int from public.notifications where recipient_id=$1 and kind='account_restricted'`, [ids.outsider]), 0, 'a warning must not use the restriction notice')
    await actor(db, ids.outsider)
    assert.equal(await scalar(db, 'select restriction_level from public.get_my_account_status()'), 'none')

    // Suspension hides normal reads and blocks reporter history, but the member
    // can still read the notices explaining what happened.
    const outsiderPost = await scalar(db, `insert into public.posts(type,item,contact,messenger,location,description,latitude,longitude)
      values ('found','Umbrella','09333333333','Outsider account','Campus','A blue umbrella',14.2005,120.882) returning id`)
    await actor(db, ids.admin)
    await db.query('select public.admin_hide_item($1,$2)', [outsiderPost, 'Hidden before the suspension.'])
    await db.query('select public.admin_restrict_account($1,$2,$3,$4)', [ids.outsider, 'suspended', 'Serious safety issue.', null])
    await admin(db)
    assert.equal(await scalar(db, `select count(*)::int from public.notifications where recipient_id=$1 and kind='content_hidden'`, [ids.outsider]), 1)
    assert.equal(await scalar(db, `select count(*)::int from public.notifications where recipient_id=$1 and kind='account_restricted'`, [ids.outsider]), 1)
    await actor(db, ids.outsider)
    assert.equal(await scalar(db, 'select restriction_level from public.get_my_account_status()'), 'suspended')
    assert.equal((await db.query('select id from public.profiles where id=$1', [ids.outsider])).rows.length, 1, 'a suspended member must still load their own profile')
    assert.equal((await db.query('select id from public.profiles where id=$1', [ids.poster])).rows.length, 0, 'a suspended member must not read other profiles')
    const visibleNotifications = (await db.query('select kind from public.notifications where recipient_id=$1', [ids.outsider])).rows.map(row => row.kind)
    assert.ok(visibleNotifications.includes('content_hidden'), 'a suspended member must still see the content notice')
    assert.ok(visibleNotifications.includes('account_restricted'), 'a suspended member must still see the account notice')
    assert.equal(await scalar(db, 'select count(*)::int from public.notifications where recipient_id=$1', [ids.poster]), 0, 'a suspended member must not read another inbox')
    assert.equal((await db.query('select id from public.posts')).rows.length, 0)
    await rejects(db.query('select * from public.list_my_reports(0)'), /suspended/)
    assert.equal(await scalar(db, 'select public.get_my_admin_status()'), false)
    await actor(db, ids.admin)
    await rejects(db.query('select public.admin_restrict_account($1,$2,$3,$4)', [ids.admin, 'limited', 'Trying to restrict myself.', null]), /another account/)
    const suspended = (await db.query(`select * from public.admin_list_user_restrictions($1) where kind='suspended'`, [ids.outsider])).rows[0]
    await db.query('select public.admin_lift_restriction($1,$2)', [suspended.id, 'The suspension was lifted.' ])
    await admin(db)
    assert.equal(await scalar(db, `select count(*)::int from public.notifications where recipient_id=$1 and kind='account_restriction_lifted'`, [ids.outsider]), 1, 'a lifted suspension must notify the account')
    await actor(db, ids.outsider)
    assert.equal(await scalar(db, 'select restriction_level from public.get_my_account_status()'), 'none')
    assert.ok((await db.query('select id from public.posts')).rows.length > 0)

    // Administrative actions are audited, including contact access.
    await admin(db)
    const auditActions = (await db.query(`select action from private.admin_audit_log where case_id = any($1::uuid[]) or entity_id in ($2,$3)`, [[caseId, postCase.id, appealCase.id], ids.requester, ids.outsider])).rows.map(row => row.action)
    for (const action of ['case_contact_viewed', 'note_added', 'reporter_replied', 'case_updated', 'content_hidden', 'content_restored', 'account_restricted', 'account_restriction_lifted']) {
      assert.ok(auditActions.includes(action), `missing audit action ${action}`)
    }

    // Older tooling can still change a legacy status without breaking the queue.
    await admin(db)
    await db.query('update public.chat_reports set review_status=$1 where id=$2', ['in_review', chatReport])
    assert.equal(await scalar(db, 'select status from private.moderation_cases where id=$1', [caseId]), 'in_review')
    const appealId = await scalar(db, 'select id from private.handover_appeals where claim_id=$1', [claim])
    await db.query('update private.handover_appeals set status=$1 where id=$2', ['resolved', appealId])
    assert.equal(await scalar(db, 'select status from private.moderation_cases where id=$1', [appealCase.id]), 'resolved')

    console.log('Admin roles, queue, case actions, content hiding, restrictions, audit and legacy status sync passed.')
  } finally {
    await db.close()
  }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
