// Isolated checks for the Messages tab conversation list; never connects to a project.
const assert = require('node:assert/strict')
const { database, read, actor, admin, scalar } = require('./validate-schema.cjs')

const list = async (db, limit = 30, offset = 0) => (await db.query('select * from public.list_my_conversations($1,$2)', [limit, offset])).rows

async function main() {
  const db = await database()
  try {
    await db.exec(read('supabase/schema.sql'))
    const [poster, requester, outsider] = ['40000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000002', '40000000-0000-4000-8000-000000000003']
    await db.query(`insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values
      ($1,'poster@cvsu.edu.ph',now(),'{"first_name":"Paula","last_name":"Poster"}'),
      ($2,'requester@cvsu.edu.ph',now(),'{"first_name":"Rico","last_name":"Requester"}'),
      ($3,'outsider@cvsu.edu.ph',now(),'{}')`, [poster, requester, outsider])
    const newPost = async item => { await actor(db, poster); return scalar(db, `insert into public.posts(type,item,contact,messenger,location,description,latitude,longitude) values ('found',$1,'09111111111','Poster','Campus','Description',14.2005,120.882) returning id`, [item]) }
    const newClaim = async (post, who = requester) => { await actor(db, who); return scalar(db, `select public.create_post_claim_with_contact($1,'This item belongs to me','09222222222','Requester')`, [post]) }

    // Pending requests have no conversation yet.
    const wallet = await newPost('Wallet')
    const walletClaim = await newClaim(wallet)
    await actor(db, requester); assert.equal((await list(db)).length, 0, 'pending request must not be listed')

    // Accepting opens an empty conversation for both participants.
    await actor(db, poster); await db.query(`select public.transition_post_claim($1,'accept')`, [walletClaim])
    let rows = await list(db)
    assert.equal(rows.length, 1); assert.equal(rows[0].claim_id, walletClaim); assert.equal(rows[0].is_poster, true)
    assert.equal(rows[0].post_item, 'Wallet'); assert.equal(rows[0].other_first_name, 'Rico'); assert.equal(rows[0].last_message_body, null); assert.equal(rows[0].unread_count, 0)
    await actor(db, requester); rows = await list(db)
    assert.equal(rows.length, 1); assert.equal(rows[0].is_poster, false); assert.equal(rows[0].other_first_name, 'Paula')

    // A message shows as the preview and unread only for the recipient.
    await db.query(`select public.send_claim_message($1,'Hi, where can we meet?')`, [walletClaim])
    rows = await list(db)
    assert.equal(rows[0].last_message_body, 'Hi, where can we meet?'); assert.equal(rows[0].last_message_sender_id, requester); assert.equal(rows[0].unread_count, 0)
    await actor(db, poster); rows = await list(db)
    assert.equal(rows[0].unread_count, 1, 'recipient must see one unread message')

    // Unrelated accounts see nothing.
    await actor(db, outsider); assert.equal((await list(db)).length, 0, 'unrelated account must not see conversations')

    // Activity order: a newer message moves an older conversation to the top.
    const umbrella = await newPost('Umbrella')
    const umbrellaClaim = await newClaim(umbrella)
    await actor(db, poster); await db.query(`select public.transition_post_claim($1,'accept')`, [umbrellaClaim])
    await admin(db)
    await db.query(`update public.claim_messages set created_at = now() - interval '1 hour' where claim_id = $1`, [walletClaim])
    await db.query(`update public.post_claims set updated_at = now() - interval '30 minutes' where id = $1`, [umbrellaClaim])
    await actor(db, poster); rows = await list(db)
    assert.deepEqual(rows.map(row => row.claim_id), [umbrellaClaim, walletClaim])
    await admin(db)
    await db.query(`insert into public.claim_messages(claim_id,sender_id,body) values ($1,$2,'On my way')`, [walletClaim, requester])
    await actor(db, poster); rows = await list(db)
    assert.deepEqual(rows.map(row => row.claim_id), [walletClaim, umbrellaClaim]); assert.equal(rows[0].last_message_body, 'On my way'); assert.equal(rows[0].unread_count, 2)

    // Paging is bounded and offsets work.
    assert.equal((await list(db, 1, 0)).length, 1); assert.equal((await list(db, 1, 1))[0].claim_id, umbrellaClaim)
    assert.equal((await list(db, 0, -5)).length, 1, 'limit and offset must be clamped')

    // Marking the claim's message notifications read clears the count.
    await db.query(`update public.notifications set read_at = now() where claim_id = $1 and kind = 'message_received' and read_at is null`, [walletClaim])
    assert.equal((await list(db))[0].unread_count, 0)

    // Hidden messages are not used as the preview.
    await admin(db)
    await db.query(`update public.claim_messages set hidden_at = now() where claim_id = $1 and body = 'On my way'`, [walletClaim])
    await actor(db, poster); rows = await list(db)
    const wallets = rows.find(row => row.claim_id === walletClaim)
    assert.equal(wallets.last_message_body, 'Hi, where can we meet?')

    // Closed requests stay listed only when they have messages.
    await db.query(`select public.transition_post_claim($1,'cancel')`, [walletClaim])
    await db.query(`select public.transition_post_claim($1,'cancel')`, [umbrellaClaim])
    rows = await list(db)
    assert.deepEqual(rows.map(row => [row.claim_id, row.claim_status]), [[walletClaim, 'cancelled']])

    // Suspended accounts see nothing.
    await admin(db)
    await db.query(`insert into private.account_restrictions(user_id,kind,reason,created_by) values ($1,'suspended','Validation',$1)`, [requester])
    await actor(db, requester); assert.equal((await list(db)).length, 0, 'suspended account must not see conversations')

    await admin(db)
    assert.equal(await scalar(db, `select has_function_privilege('anon','public.list_my_conversations(integer,integer)','EXECUTE')`), false)
    assert.equal(await scalar(db, `select prosecdef from pg_proc where proname = 'list_my_conversations'`), false, 'must run with caller permissions')
    console.log('Conversation list: participants, ordering, previews, unread counts, paging, hidden messages, closed requests and suspension passed.')
  } finally { await db.close() }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
