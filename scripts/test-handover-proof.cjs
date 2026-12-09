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
    const post = await scalar(db, `insert into public.posts(type,item,contact,messenger,location,description) values ('found','Calculator','09111111111','Poster','Campus','Scientific calculator') returning id`)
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

    // Upload permissions follow the giver role.
    const name = suffix => `${poster}/${claim}/${suffix}.jpg`
    await actor(db, poster); assert.equal(await scalar(db, 'select private.can_upload_handover_proof($1)', [name('a')]), true)
    await actor(db, requester); assert.equal(await scalar(db, 'select private.can_upload_handover_proof($1)', [`${requester}/${claim}/a.jpg`]), false, 'recipient cannot upload giver proof')
    await actor(db, outsider); assert.equal(await scalar(db, 'select private.can_upload_handover_proof($1)', [`${outsider}/${claim}/a.jpg`]), false)
    await actor(db, poster); assert.equal(await scalar(db, 'select private.can_upload_handover_proof($1)', [`${requester}/${claim}/a.jpg`]), false, 'path must start with own id')

    await actor(db, requester); const issued = (await db.query('select * from public.generate_handover_code($1)', [claim])).rows[0]
    const verify = (code, paths) => scalar(db, 'select public.verify_handover_code($1,$2,null,$3)', [claim, code, paths])

    // Proof is required and validated before the code is checked.
    await assert.rejects(verify(issued.code, await proofFor(db, requester, claim)), /handover is unavailable/, 'recipient cannot verify')
    await actor(db, poster)
    await assert.rejects(verify(issued.code, null), /HANDOVER_PROOF_REQUIRED/)
    await assert.rejects(verify(issued.code, []), /HANDOVER_PROOF_REQUIRED/)
    await assert.rejects(verify(issued.code, [name('missing')]), /HANDOVER_PROOF_INVALID/, 'object must exist')
    await assert.rejects(verify(issued.code, [`${poster}/${post}/x.jpg`]), /HANDOVER_PROOF_INVALID/, 'path must belong to this request')
    const four = [...await proofFor(db, poster, claim), ...await proofFor(db, poster, claim), ...await proofFor(db, poster, claim), ...await proofFor(db, poster, claim)]
    await assert.rejects(verify(issued.code, four), /HANDOVER_PROOF_INVALID/, 'at most three photos')
    await assert.rejects(verify(issued.code, [four[0], four[0]]), /HANDOVER_PROOF_INVALID/, 'no duplicates')
    await admin(db); assert.equal(await scalar(db, 'select count(*)::int from private.handover_attempts'), 0, 'proof errors are not code attempts')
    assert.equal(await scalar(db, `select has_function_privilege('authenticated','public.verify_handover_code_without_proof(uuid,text,text)','EXECUTE')`), false, 'old entry point must not be callable')

    // A wrong code records an attempt but no proof.
    await actor(db, poster)
    const wrong = issued.code === '000000' ? '000001' : '000000'
    assert.equal(await verify(wrong, [four[0]]), 'invalid')
    await admin(db); assert.equal(await scalar(db, 'select count(*)::int from private.handover_proofs'), 0)
    await actor(db, poster); assert.equal(await scalar(db, 'select private.can_delete_handover_proof($1)', [four[0]]), true, 'unused upload can be removed')

    // A correct code records the proof atomically and locks it.
    const used = [four[1], four[2]]
    assert.equal(await verify(issued.code, used), 'verified')
    await admin(db)
    assert.deepEqual((await db.query('select uploader_id, image_paths from private.handover_proofs where claim_id=$1', [claim])).rows, [{ uploader_id: poster, image_paths: used }])
    await assert.rejects(db.query(`update private.handover_proofs set image_paths = array['x'] where claim_id=$1`, [claim]), /cannot be changed/)
    await actor(db, poster); assert.equal(await scalar(db, 'select private.can_delete_handover_proof($1)', [used[0]]), false, 'recorded proof cannot be deleted')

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
    await actor(db, requester); assert.equal(await scalar(db, 'select private.can_read_handover_proof($1)', [four[3]]), false, 'unsubmitted uploads stay private to the uploader')

    // Completing the handover still works and clears the in-progress flag.
    assert.equal(await scalar(db, 'select public.complete_handover($1)', [claim]), 'completed')
    await actor(db, outsider); assert.equal(await inProgress(post), false)
    console.log('Handover proof: giver-only upload, required and validated paths, atomic recording, immutability, visibility and feed flag passed.')
  } finally { await db.close() }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
