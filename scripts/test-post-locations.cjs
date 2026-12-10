// Isolated checks for pinned post locations; never connects to a project.
const assert = require('node:assert/strict')
const { database, read, actor, admin, scalar } = require('./validate-schema.cjs')

const LIBRARY = [14.1993796, 120.8823158]
const NEAR_LIBRARY = [14.1996570, 120.8823158]
const OUTSIDE_CAMPUS = [14.25, 120.95]

async function main() {
  const db = await database()
  try {
    await db.exec(read('supabase/schema.sql'))
    const [poster, other] = ['70000000-0000-4000-8000-000000000001', '70000000-0000-4000-8000-000000000002']
    await db.query(`insert into auth.users(id,email,email_confirmed_at) values ($1,'poster@cvsu.edu.ph',now()),($2,'other@cvsu.edu.ph',now())`, [poster, other])
    const insert = (lat, lon, location = 'Typed somewhere else', detail = null) => scalar(db,
      `insert into public.posts(type,item,contact,messenger,location,description,latitude,longitude,location_detail) values ('found','Wallet','09111111111','Poster',$1,'Black wallet',$2,$3,$4) returning id`, [location, lat, lon, detail])
    const read_ = async id => { await admin(db); return (await db.query('select location, location_detail, latitude, longitude from public.posts where id=$1', [id])).rows[0] }

    // The name comes from the pin, never from the typed text.
    await admin(db); assert.equal(await scalar(db, 'select count(*)::int from private.campus_places'), 51)
    await actor(db, poster)
    const inside = await insert(...LIBRARY, 'Gymnasium', '  2nd floor, reading area  ')
    assert.deepEqual(await read_(inside), { location: 'University Library', location_detail: '2nd floor, reading area', latitude: LIBRARY[0], longitude: LIBRARY[1] })
    await actor(db, poster); const near = await insert(...NEAR_LIBRARY)
    assert.equal((await read_(near)).location, 'Near University Library')
    await actor(db, poster)
    assert.equal(await scalar(db, 'select public.describe_campus_location($1,$2)', LIBRARY), 'University Library')
    await assert.rejects(db.query('select public.describe_campus_location($1,$2)', OUTSIDE_CAMPUS), /LOCATION_OUTSIDE_CAMPUS/)
    await assert.rejects(db.query('select public.describe_campus_location(null,null)'), /LOCATION_OUTSIDE_CAMPUS/)

    // A pin is required for new posts, must be on campus, and details stay short.
    await assert.rejects(insert(null, null, 'Library'), /LOCATION_PIN_REQUIRED/)
    await assert.rejects(insert(...OUTSIDE_CAMPUS), /posts_campus_coordinates/)
    await assert.rejects(insert(...LIBRARY, 'x', 'x'.repeat(121)), /location_detail/)
    const blank = await insert(...LIBRARY, 'x', '   ')
    assert.equal((await read_(blank)).location_detail, null)

    // Moving the pin renames the location; typed text cannot override it; the pin cannot be removed.
    await actor(db, poster)
    await db.query('update public.posts set latitude=$2, longitude=$3 where id=$1', [inside, ...NEAR_LIBRARY])
    assert.equal((await read_(inside)).location, 'Near University Library')
    await actor(db, poster); await db.query(`update public.posts set location='Main Gate' where id=$1`, [inside])
    assert.equal((await read_(inside)).location, 'Near University Library')
    await actor(db, poster); await assert.rejects(db.query('update public.posts set latitude=null, longitude=null where id=$1', [inside]), /LOCATION_PIN_REQUIRED/)

    // Older posts keep their typed location until their details are edited.
    await admin(db)
    const legacy = await scalar(db, `insert into public.posts(user_id,type,item,contact,messenger,location,description) values ($1,'lost','Umbrella','09111111111','Poster','Old canteen','Black umbrella') returning id`, [poster])
    assert.equal((await read_(legacy)).location, 'Old canteen')
    // System updates (for example by administrators) leave an existing name alone.
    const typedPinned = await scalar(db, `insert into public.posts(user_id,type,item,contact,messenger,location,description,latitude,longitude) values ($1,'found','Pen','09111111111','Poster','Typed by hand','Blue pen',$2,$3) returning id`, [poster, ...LIBRARY])
    await db.query(`update public.posts set location='Typed by hand' where id=$1`, [typedPinned])
    await db.query(`update public.posts set status='returned' where id=$1`, [typedPinned])
    assert.equal((await read_(typedPinned)).location, 'Typed by hand')
    await actor(db, poster); await db.query(`update public.posts set description='Blue gel pen' where id=$1`, [typedPinned])
    assert.equal((await read_(typedPinned)).location, 'University Library', 'a poster edit renames from the pin')
    await admin(db)
    await actor(db, poster); await assert.rejects(db.query(`update public.posts set description='Black folding umbrella' where id=$1`, [legacy]), /LOCATION_PIN_REQUIRED/)
    await actor(db, poster); await db.query(`update public.posts set description='Black folding umbrella', latitude=$2, longitude=$3 where id=$1`, [legacy, ...LIBRARY])
    assert.equal((await read_(legacy)).location, 'University Library')

    // Clients can read the detail but not the place list; only signed-in users can name a pin.
    await actor(db, other)
    assert.equal(await scalar(db, 'select location_detail from public.posts where id=$1', [inside]), '2nd floor, reading area')
    await assert.rejects(db.query('select * from private.campus_places'), /permission denied/)
    await admin(db)
    assert.equal(await scalar(db, `select has_function_privilege('anon','public.describe_campus_location(double precision,double precision)','EXECUTE')`), false)
    console.log('Post locations: pin-derived names, near-place labels, required on-campus pins, details, relabelling, legacy edits and access passed.')
  } finally { await db.close() }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
