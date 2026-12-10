// Isolated checks for handover proof and the feed handover flag; never connects to a project.
const assert = require('node:assert/strict')
const { database, read, actor, admin, scalar, proofFor } = require('./validate-schema.cjs')

async function main() {
  const db = await database()
  try {
    await db.exec(read('supabase/schema.sql'))
    const [poster, requester, outsider, moderator] = ['50000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000003', '50000000-0000-4000-8000-000000000004']
    await db.query(`insert into auth.users(id,email,email_confirmed_at) values ($1,'poster@cvsu.edu.ph',now()),($2,'requester@cvsu.edu.ph',now()),($3,'outsider@cvsu.edu.ph',now()),($4,'moderator@cvsu.edu.ph',now())`, [poster, requester, outsider, moderator])
    await db.query('insert into private.admin_users(user_id) values ($1)', [moderator])
    const inProgress = async post => scalar(db, 'select exists(select 1 from public.post_handovers where post_id=$1)', [post])

    // A found post: the poster is the giver, the requester receives the item.
    await actor(db, poster)
    const post = await scalar(db, `insert into public.posts(type,item,contact,messenger,location,description,latitude,longitude) values ('found','Calculator','09111111111','Poster','Campus','Scientific calculator',14.2005,120.882) returning id`)
    await actor(db, requester)
    const claim = await scalar(db, `select public.create_post_claim_with_contact($1,'It has my name engraved','09222222222','Requester')`, [post])
    await actor(db, outsider); assert.equal(await inProgress(post), false, 'pending request is not a handover')
    await actor(db, poster); await db.query(`select public.transition_post_claim($1,'accept')`, [claim])
    await actor(db, outsider)
    assert.equal(await inProgress(post), true, 'accepted request shows as in progress to other verified users')
    assert.equal(await scalar(db, 'select count(*)::int from public.posts p join public.post_handovers h on h.post_id = p.id'), 1, 'flag must be joinable for filtering')
    assert.equal(await scalar(db, `select has_table_privilege('authenticated','public.post_handovers','INSERT')`), false, 'clients cannot write handover state')
    await admin(db); await db.query(`insert into private.account_restrictions(user_id,kind,reason,created_by) values ($1,'suspended','Validation',$2)`, [outsider, moderator])
    await actor(db, outsider); assert.equal(await inProgress(post), false, 'suspended accounts see no handover state')
    await admin(db); await db.query('update private.account_restrictions set revoked_at = now() where user_id = $1', [outsider])

    // Meetup photos come from the owner, who receives the item (the requester on a found post).
    const name = suffix => `${requester}/${claim}/${suffix}.jpg`
    await actor(db, requester); assert.equal(await scalar(db, 'select private.can_upload_handover_proof($1)', [name('a')]), true)
    await actor(db, poster); assert.equal(await scalar(db, 'select private.can_upload_handover_proof($1)', [`${poster}/${claim}/a.jpg`]), false, 'finder cannot upload meetup proof')
    await actor(db, outsider); assert.equal(await scalar(db, 'select private.can_upload_handover_proof($1)', [`${outsider}/${claim}/a.jpg`]), false)
    await actor(db, requester); assert.equal(await scalar(db, 'select private.can_upload_handover_proof($1)', [`${poster}/${claim}/a.jpg`]), false, 'path must start with own id')

    // The code is issued only with valid meetup photos.
    const generate = (paths, note = null) => db.query('select * from public.generate_handover_code($1,$2,$3)', [claim, paths, note])
    await actor(db, poster); await assert.rejects(generate(await proofFor(db, poster, claim)), /handover is unavailable/, 'finder cannot issue the code')
    await actor(db, requester)
    await assert.rejects(generate(null), /HANDOVER_PROOF_REQUIRED/)
    await assert.rejects(generate([]), /HANDOVER_PROOF_REQUIRED/)
    await assert.rejects(generate([name('missing')]), /HANDOVER_PROOF_INVALID/, 'object must exist')
    await assert.rejects(generate([`${requester}/${post}/x.jpg`]), /HANDOVER_PROOF_INVALID/, 'path must belong to this request')
    const four = [...await proofFor(db, requester, claim), ...await proofFor(db, requester, claim), ...await proofFor(db, requester, claim), ...await proofFor(db, requester, claim)]
    await assert.rejects(generate(four), /HANDOVER_PROOF_INVALID/, 'at most three photos')
    await assert.rejects(generate([four[0], four[0]]), /HANDOVER_PROOF_INVALID/, 'no duplicates')
    await assert.rejects(generate([four[0]], 'x'.repeat(501)), /ACTION_NOTE_TOO_LONG/)
    await admin(db); assert.equal(await scalar(db, 'select count(*)::int from private.handover_issuance'), 0, 'refused photos do not use up a code')
    for (const fn of ['verify_handover_code_without_proof(uuid,text,text)', 'generate_handover_code_without_proof(uuid)', 'get_handover_code_status_without_proof(uuid)']) assert.equal(await scalar(db, `select has_function_privilege('authenticated','public.${fn}','EXECUTE')`), false, `${fn} must not be callable`)

    const used = [four[1], four[2]]
    await actor(db, requester); const issued = (await generate(used, 'Thanks for meeting me at the gate!')).rows[0]
    assert.equal((await db.query('select proof_count from public.get_handover_code_status($1)', [claim])).rows[0].proof_count, 2)
    assert.equal(await scalar(db, 'select private.can_delete_handover_proof($1)', [used[0]]), false, 'photos on an issued code cannot be removed')
    assert.equal(await scalar(db, 'select private.can_delete_handover_proof($1)', [four[0]]), true, 'unused upload can be removed')
    await actor(db, poster); assert.equal(await scalar(db, 'select private.can_read_handover_proof($1)', [used[0]]), false, 'finder sees photos only after verification')
    await admin(db); assert.equal(await scalar(db, 'select count(*)::int from private.handover_proofs'), 0)

    // Only the finder verifies; a wrong code completes nothing.
    const verify = (code, note = null) => scalar(db, 'select public.verify_handover_code($1,$2,null,$3)', [claim, code, note])
    await actor(db, requester); await assert.rejects(verify(issued.code), /handover is unavailable/, 'owner cannot verify own code')
    await actor(db, poster)
    const wrong = issued.code === '000000' ? '000001' : '000000'
    assert.equal(await verify(wrong), 'invalid')
    await admin(db); assert.equal(await scalar(db, 'select count(*)::int from private.handover_proofs'), 0)
    assert.equal(await scalar(db, 'select status from public.post_claims where id=$1', [claim]), 'accepted')

    // The correct code locks the photos and completes the handover in one step.
    await actor(db, poster); assert.equal(await verify(issued.code, 'Glad it is back with you.'), 'completed')
    await admin(db)
    assert.deepEqual((await db.query('select uploader_id, image_paths from private.handover_proofs where claim_id=$1', [claim])).rows, [{ uploader_id: requester, image_paths: used }])
    assert.equal(await scalar(db, 'select status from public.post_claims where id=$1', [claim]), 'completed')
    assert.equal(await scalar(db, 'select status from public.posts where id=$1', [post]), 'returned')
    assert.deepEqual((await db.query('select sender_id, body, action_kind from public.claim_messages where claim_id=$1 order by created_at, id', [claim])).rows, [
      { sender_id: requester, body: 'Thanks for meeting me at the gate!', action_kind: 'handover_completed' },
      { sender_id: poster, body: 'Glad it is back with you.', action_kind: 'handover_verified' },
    ])
    await assert.rejects(db.query(`update private.handover_proofs set image_paths = array['x'] where claim_id=$1`, [claim]), /cannot be changed/)
    await actor(db, requester); assert.equal(await scalar(db, 'select private.can_delete_handover_proof($1)', [used[0]]), false, 'recorded proof cannot be deleted')
    await actor(db, outsider); assert.equal(await inProgress(post), false, 'completed handover is no longer in progress')

    // Participants and administrators can see it; others cannot.
    for (const who of [poster, requester, moderator]) {
      await actor(db, who)
      const rows = (await db.query('select * from public.get_handover_proofs($1)', [claim])).rows
      assert.equal(rows.length, 1); assert.deepEqual(rows[0].image_paths, used)
      assert.equal(await scalar(db, 'select private.can_read_handover_proof($1)', [used[0]]), true)
    }
    await actor(db, outsider)
    await assert.rejects(db.query('select * from public.get_handover_proofs($1)', [claim]), /Request not found/)
    assert.equal(await scalar(db, 'select private.can_read_handover_proof($1)', [used[0]]), false)
    await actor(db, poster); assert.equal(await scalar(db, 'select private.can_read_handover_proof($1)', [four[3]]), false, 'unsubmitted uploads stay private to the uploader')

    // On a lost post the poster owns the item. A new code reuses the photos already attached.
    await actor(db, poster)
    const lostPost = await scalar(db, `insert into public.posts(type,item,contact,messenger,location,description,latitude,longitude) values ('lost','Umbrella','09111111111','Poster','Campus','Black umbrella',14.2005,120.882) returning id`)
    await actor(db, requester); const lostClaim = await scalar(db, `select public.create_post_claim_with_contact($1,'I found a black umbrella','09222222222','Requester')`, [lostPost])
    await actor(db, poster); await db.query(`select public.transition_post_claim($1,'accept')`, [lostClaim])
    const photo = await proofFor(db, poster, lostClaim)
    await db.query('select * from public.generate_handover_code($1,$2)', [lostClaim, photo])
    await admin(db)
    await db.query(`update private.handover_codes set expires_at=now()-interval '6 minutes' where claim_id=$1`, [lostClaim])
    await db.query(`update private.handover_issuance set issued_at=now()-interval '16 minutes' where claim_id=$1`, [lostClaim])
    await actor(db, poster); const again = (await db.query('select * from public.generate_handover_code($1)', [lostClaim])).rows[0]
    await actor(db, requester)
    assert.equal(await scalar(db, 'select public.verify_handover_code($1,null,$2)', [lostClaim, again.token]), 'completed')
    await admin(db); assert.deepEqual((await db.query('select uploader_id, image_paths from private.handover_proofs where claim_id=$1', [lostClaim])).rows, [{ uploader_id: poster, image_paths: photo }])

    // Codes issued before photos were required cannot complete a handover.
    await actor(db, poster)
    const oldPost = await scalar(db, `insert into public.posts(type,item,contact,messenger,location,description,latitude,longitude) values ('found','Mug','09111111111','Poster','Campus','White mug',14.2005,120.882) returning id`)
    await actor(db, requester); const oldClaim = await scalar(db, `select public.create_post_claim_with_contact($1,'It has a chip on the handle','09222222222','Requester')`, [oldPost])
    await actor(db, poster); await db.query(`select public.transition_post_claim($1,'accept')`, [oldClaim])
    await actor(db, requester); await assert.rejects(db.query('select * from public.generate_handover_code_without_proof($1)', [oldClaim]), /permission denied/, 'old issue path is not callable')
    await admin(db); await db.query(`update private.handover_issuance set issued_at = now() - interval '2 minutes' where actor_id=$1`, [requester])
    const legacy = (await db.query('select * from public.generate_handover_code_without_proof($1)', [oldClaim])).rows[0]
    await actor(db, poster); assert.equal(await scalar(db, 'select public.verify_handover_code($1,$2,null)', [oldClaim, legacy.code]), 'expired')

    // A handover the finder verified under the earlier order still finishes with the owner's receipt.
    await admin(db)
    await db.query('update public.post_claims set poster_confirmed_at = now() where id=$1', [oldClaim])
    await db.query('update private.handover_codes set verified_at = now() where claim_id=$1', [oldClaim])
    await actor(db, requester); assert.equal(await scalar(db, 'select public.complete_handover($1)', [oldClaim]), 'completed')
    console.log('Meetup proof: owner-only upload before the code, validated paths, one-step completion, ordered notes, reuse, legacy receipt, immutability, visibility and feed flag passed.')
  } finally { await db.close() }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
