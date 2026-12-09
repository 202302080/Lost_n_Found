// Isolated checks for notes left with request actions; never connects to a project.
const assert = require('node:assert/strict')
const { database, read, actor, admin, scalar, proofFor } = require('./validate-schema.cjs')

async function main() {
  const db = await database()
  try {
    await db.exec(read('supabase/schema.sql'))
    const [poster, requester, outsider] = ['60000000-0000-4000-8000-000000000001', '60000000-0000-4000-8000-000000000002', '60000000-0000-4000-8000-000000000003']
    await db.query(`insert into auth.users(id,email,email_confirmed_at) values ($1,'poster@cvsu.edu.ph',now()),($2,'requester@cvsu.edu.ph',now()),($3,'outsider@cvsu.edu.ph',now())`, [poster, requester, outsider])
    const newPost = async (type, item) => { await actor(db, poster); return scalar(db, `insert into public.posts(type,item,contact,messenger,location,description) values ($1,$2,'09111111111','Poster','Campus','Description') returning id`, [type, item]) }
    const newClaim = async post => { await actor(db, requester); return scalar(db, `select public.create_post_claim_with_contact($1,'This item is mine, it has a sticker','09222222222','Requester')`, [post]) }
    const act = (claim, action, note) => db.query('select public.transition_post_claim_with_note($1,$2,$3)', [claim, action, note])
    const notes = async claim => { await admin(db); return (await db.query('select sender_id, body, action_kind from public.claim_messages where claim_id=$1 order by created_at, id', [claim])).rows }
    const status = async claim => { await admin(db); return scalar(db, 'select status from public.post_claims where id=$1', [claim]) }

    // Decline with a note works on a pending request, where chat is otherwise closed.
    const declined = await newClaim(await newPost('found', 'Umbrella'))
    await actor(db, poster); await act(declined, 'reject', '  Sorry, the colour does not match.  ')
    assert.equal(await status(declined), 'rejected')
    assert.deepEqual(await notes(declined), [{ sender_id: poster, body: 'Sorry, the colour does not match.', action_kind: 'declined' }])
    await actor(db, requester); assert.equal(await scalar(db, 'select count(*)::int from public.claim_messages where claim_id=$1', [declined]), 1, 'requester can read the decline note')
    await admin(db); assert.equal(await scalar(db, `select count(*)::int from public.notifications where claim_id=$1 and recipient_id=$2 and kind='message_received'`, [declined, requester]), 1)

    // A too-long note rejects the whole action; a blank note adds nothing.
    const wallet = await newPost('found', 'Wallet')
    const walletClaim = await newClaim(wallet)
    await actor(db, poster)
    await assert.rejects(act(walletClaim, 'accept', 'x'.repeat(501)), /ACTION_NOTE_TOO_LONG/)
    assert.equal(await status(walletClaim), 'pending', 'action must not happen when the note is rejected')
    await actor(db, poster); await assert.rejects(act(walletClaim, 'confirm', 'hi'), /not available/)
    await actor(db, outsider); await assert.rejects(act(walletClaim, 'accept', 'hi'), /not found|not available|unavailable/i)
    await actor(db, poster); await act(walletClaim, 'accept', '   ')
    assert.equal(await status(walletClaim), 'accepted'); assert.deepEqual(await notes(walletClaim), [])

    // The word filter applies, and notes do not use the chat rate limit.
    await actor(db, requester); await db.query(`select public.send_claim_message($1,'Hello there')`, [walletClaim])
    await admin(db); const events = await scalar(db, 'select count(*)::int from private.claim_message_rate_events')

    // A block refuses the note and rolls back the cancellation; cancelling without a note still works.
    await actor(db, poster); await db.query('insert into public.user_blocks(blocker_id,blocked_id) values ($1,$2)', [poster, requester])
    await assert.rejects(act(walletClaim, 'cancel', 'Cancelling now'), /ACTION_NOTE_BLOCKED/)
    assert.equal(await status(walletClaim), 'accepted')
    await actor(db, poster); await db.query('delete from public.user_blocks where blocker_id=$1', [poster])

    // Verification note is recorded only on success; receipt note on completion.
    await actor(db, requester); const issued = (await db.query('select * from public.generate_handover_code($1)', [walletClaim])).rows[0]
    await actor(db, poster)
    const wrong = issued.code === '000000' ? '000001' : '000000'
    assert.equal(await scalar(db, 'select public.verify_handover_code($1,$2,null,$3,$4)', [walletClaim, wrong, await proofFor(db, poster, walletClaim), 'Handed it over']), 'invalid')
    assert.equal((await notes(walletClaim)).filter(note => note.action_kind).length, 0, 'failed verification leaves no note')
    await actor(db, poster)
    assert.equal(await scalar(db, 'select public.verify_handover_code($1,$2,null,$3,$4)', [walletClaim, issued.code, await proofFor(db, poster, walletClaim), 'You gago, here it is']), 'verified')
    await actor(db, requester)
    assert.equal(await scalar(db, 'select public.complete_handover_with_note($1,$2)', [walletClaim, 'Got it, thank you!']), 'completed')
    assert.deepEqual((await notes(walletClaim)).filter(note => note.action_kind), [
      { sender_id: poster, body: 'You ****, here it is', action_kind: 'handover_verified' },
      { sender_id: requester, body: 'Got it, thank you!', action_kind: 'handover_completed' },
    ])
    await admin(db); assert.equal(await scalar(db, 'select count(*)::int from private.claim_message_rate_events'), events, 'notes are not chat rate events')
    assert.equal(await scalar(db, `select status from public.posts where id=$1`, [wallet]), 'returned')

    // The requester can cancel a pending request with a note.
    const bag = await newClaim(await newPost('lost', 'Bag'))
    await actor(db, requester); await act(bag, 'cancel', 'Found it myself, sorry!')
    assert.equal(await status(bag), 'cancelled'); assert.equal((await notes(bag))[0].action_kind, 'cancelled')

    // Limited accounts may still act, but not leave a note.
    const keys = await newClaim(await newPost('found', 'Keys'))
    await admin(db); await db.query(`insert into private.account_restrictions(user_id,kind,reason,created_by) values ($1,'limited','Validation',$1)`, [poster])
    await actor(db, poster); await assert.rejects(act(keys, 'reject', 'No'), /ACTION_NOTE_RESTRICTED/)
    await act(keys, 'reject', null); assert.equal(await status(keys), 'rejected')

    await admin(db)
    for (const fn of ['transition_post_claim_with_note(uuid,text,text)', 'complete_handover_with_note(uuid,text)', 'verify_handover_code(uuid,text,text,text[],text)']) assert.equal(await scalar(db, `select has_function_privilege('anon','public.${fn}','EXECUTE')`), false, fn)
    assert.equal(await scalar(db, `select has_function_privilege('authenticated','private.add_action_note(uuid,text,text)','EXECUTE')`), false)
    console.log('Action notes: accept, decline, cancel, verification and receipt notes, atomic rollback, length, blocks, limits, word filter and rate exemption passed.')
  } finally { await db.close() }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
