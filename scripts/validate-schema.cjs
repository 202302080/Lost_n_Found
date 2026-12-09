// Isolated Postgres checks with minimal Auth/Storage stubs; never connects to a project.
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { PGlite } = require('@electric-sql/pglite')
const { pgcrypto } = require('@electric-sql/pglite/contrib/pgcrypto')

const root = path.resolve(__dirname, '..')
const read = file => fs.readFileSync(path.join(root, file), 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
const schema = read('supabase/schema.sql')
const teardown = read('supabase/drop_schema.sql')
const migrations = fs.readdirSync(path.join(root, 'supabase/migrations')).filter(name => /^\d+.*\.sql$/.test(name)).sort()
let previousMarker = -1
for (const name of migrations.filter(name => name > '20261209000000_reopen_claims.sql')) {
  const expected = `-- BEGIN MIGRATION ${name}\n${read(`supabase/migrations/${name}`).trim()}\n-- END MIGRATION ${name}`
  const position = schema.indexOf(expected)
  assert(position > previousMarker, `schema.sql is missing, out of order, or differs from ${name}`)
  previousMarker = position
}

const fixture = `
create role anon; create role authenticated; create role supabase_auth_admin;
create schema auth; create schema storage; create schema extensions;
create table auth.users(
  id uuid primary key,
  instance_id uuid,
  aud text default 'authenticated',
  role text default 'authenticated',
  email text,
  encrypted_password text,
  email_confirmed_at timestamptz,
  confirmation_token text default '',
  email_change text default '',
  email_change_token_new text default '',
  email_change_token_current text default '',
  recovery_token text default '',
  phone_change text default '',
  phone_change_token text default '',
  raw_app_meta_data jsonb default '{}'::jsonb,
  raw_user_meta_data jsonb default '{}'::jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create table auth.mfa_factors(id uuid primary key, user_id uuid not null, status text not null);
create table auth.identities(
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  provider text not null,
  provider_id text not null,
  identity_data jsonb not null default '{}'::jsonb,
  last_sign_in_at timestamptz,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  unique (provider_id, provider)
);
create table auth.sessions(id uuid primary key, user_id uuid, user_agent text, created_at timestamptz, updated_at timestamptz, not_after timestamptz);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create table auth.refresh_tokens(id uuid primary key, session_id uuid references auth.sessions(id) on delete cascade);
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb) $$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid(), auth.jwt() to anon, authenticated;
create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security;
create function storage.foldername(text) returns text[] language sql immutable as $$ select string_to_array($1, '/') $$;
create table public.unrelated_validation_object(id integer);
create publication supabase_realtime;
`

async function database() { const db = new PGlite({ extensions: { pgcrypto } }); await db.exec(fixture); return db }
async function scalar(db, sql, params = []) { const result = await db.query(sql, params); return Object.values(result.rows[0] || {})[0] }
async function actor(db, id) { await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id]); await db.exec('set role authenticated') }
async function admin(db) { await db.exec('reset role') }
// Simulates the giver's proof upload; returns the path array verify_handover_code needs.
async function proofFor(db, actorId, claimId) {
  await admin(db)
  const name = `${actorId}/${claimId}/${require('node:crypto').randomUUID()}.jpg`
  await db.query("insert into storage.objects(bucket_id,name) values ('handover-proofs',$1)", [name])
  await actor(db, actorId)
  return [name]
}
async function snapshot(db) {
  const queries = [
    `select n.nspname, c.relname, a.attname, format_type(a.atttypid,a.atttypmod) type, a.attnotnull, pg_get_expr(d.adbin,d.adrelid) default_value, a.attidentity, a.attgenerated from pg_class c join pg_namespace n on n.oid=c.relnamespace join pg_attribute a on a.attrelid=c.oid left join pg_attrdef d on d.adrelid=c.oid and d.adnum=a.attnum where n.nspname in ('public','private') and c.relkind in ('r','p') and c.relname <> 'unrelated_validation_object' and a.attnum>0 and not a.attisdropped order by 1,2,3`,
    `select n.nspname, p.proname, pg_get_function_identity_arguments(p.oid) args, pg_get_functiondef(p.oid) definition from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') order by 1,2,3`,
    `select schemaname, tablename, policyname, roles, cmd, qual, with_check from pg_policies where schemaname in ('public','private','storage') order by 1,2,3`,
    `select n.nspname, c.relname, con.conname, pg_get_constraintdef(con.oid) definition from pg_constraint con join pg_class c on c.oid=con.conrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','private') order by 1,2,3`,
    `select schemaname, tablename, indexname, indexdef from pg_indexes where schemaname in ('public','private') and tablename <> 'unrelated_validation_object' order by 1,2,3`,
    `select n.nspname, c.relname, t.tgname, pg_get_triggerdef(t.oid) definition from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where not t.tgisinternal and n.nspname in ('public','private','auth') order by 1,2,3`,
    `select schemaname, tablename from pg_publication_tables where pubname='supabase_realtime' order by 1,2`,
    `select n.nspname, p.proname, pg_get_function_identity_arguments(p.oid) args, has_function_privilege('authenticated', p.oid, 'EXECUTE') authenticated, has_function_privilege('anon', p.oid, 'EXECUTE') anon from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') order by 1,2,3`,
  ]
  const result = []
  for (const q of queries) result.push((await db.query(q)).rows)
  return result
}

async function exercise(db) {
  const [poster, requester, outsider] = ['10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000003']
  await db.query(`insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values ($1,'poster@cvsu.edu.ph',now(),'{}'),($2,'requester@cvsu.edu.ph',now(),'{}'),($3,'outsider@cvsu.edu.ph',now(),'{}')`, [poster,requester,outsider])
  const post = await scalar(db, `insert into public.posts(user_id,type,item,contact,messenger,location,description) values ($1,'found','Wallet','09111111111','Poster account','Campus','Black wallet') returning id`, [poster])
  await actor(db, requester)
  const claim = await scalar(db, `select public.create_post_claim_with_contact($1,'A distinctive black wallet','09222222222','Requester account')`, [post])
  assert.equal((await db.query('select * from public.get_request_counterparty_contact($1)', [claim])).rows.length, 0, 'pending request must not reveal contact')
  assert.equal(await scalar(db, `select has_function_privilege('authenticated','public.transition_post_claim_legacy(uuid,text)','EXECUTE')`), false)
  assert.equal(await scalar(db, `select has_table_privilege('authenticated','private.requester_claim_contact','SELECT')`), false)
  await assert.rejects(db.query(`select public.transition_post_claim($1,'confirm')`, [claim]), /secure handover/)
  await actor(db, poster)
  await db.query(`select public.transition_post_claim($1,'accept')`, [claim])
  assert.equal((await db.query('select * from public.get_request_counterparty_contact($1)', [claim])).rows[0].contact, '09222222222')
  const report = await scalar(db, `select public.report_claim_content_categorized($1,null,'Suspicious request details','fraud')`, [claim])
  let ownReports = (await db.query('select * from public.list_my_chat_reports(0)')).rows
  assert.equal(ownReports.length, 1); assert.equal(ownReports[0].category, 'fraud'); assert.equal(ownReports[0].review_status, 'submitted')
  assert.equal(await scalar(db, `select has_table_privilege('authenticated','private.chat_report_replies','INSERT')`), false)
  assert.equal(await scalar(db, `select has_table_privilege('authenticated','public.chat_reports','UPDATE')`), false)
  await actor(db, outsider)
  assert.equal((await db.query('select * from public.get_request_counterparty_contact($1)', [claim])).rows.length, 0, 'unrelated account must not see contact')
  assert.equal((await db.query('select * from public.list_my_chat_reports(0)')).rows.length, 0, 'unrelated account must not see reports')
  await assert.rejects(db.query(`select * from public.generate_handover_code($1)`, [claim]), /not found|unavailable/i)
  await admin(db)
  await db.query(`insert into private.chat_report_replies(report_id,author_id,message) values ($1,$2,'Thank you for the report')`, [report, outsider])
  await actor(db, poster)
  ownReports = (await db.query('select * from public.list_my_chat_reports(0)')).rows
  assert.equal(ownReports[0].reply, 'Thank you for the report')
  await actor(db, requester)
  assert.equal((await db.query('select * from public.list_my_chat_reports(0)')).rows.length, 0, 'reported user must not see reporter history')
  assert.equal((await db.query('select * from public.get_request_counterparty_contact($1)', [claim])).rows[0].contact, '09111111111')
  const issued = (await db.query('select * from public.generate_handover_code($1)', [claim])).rows[0]
  assert.match(issued.code, /^\d{6}$/); assert.match(issued.token, /^[0-9a-f]{64}$/)
  const status = (await db.query('select * from public.get_handover_code_status($1)', [claim])).rows[0]
  assert.equal(new Date(status.expires_at).getTime(), new Date(issued.expires_at).getTime())
  assert.equal(new Date(status.next_available_at).getTime() - new Date(status.expires_at).getTime(), 300000)
  assert.deepEqual(Object.keys(status).sort(), ['expires_at', 'next_available_at', 'server_time', 'verified'])
  await assert.rejects(db.query('select * from public.generate_handover_code($1)', [claim]), /HANDOVER_CODE_WAIT/)
  await actor(db, poster)
  const wrongCode = issued.code === '000000' ? '000001' : '000000'
  assert.equal(await scalar(db, 'select public.verify_handover_code($1,$2,null,$3)', [claim, wrongCode, await proofFor(db, poster, claim)]), 'invalid')
  assert.equal(await scalar(db, 'select public.verify_handover_code($1,$2,null,$3)', [claim, issued.code, await proofFor(db, poster, claim)]), 'verified')
  assert.equal(await scalar(db, 'select public.verify_handover_code($1,$2,null,$3)', [claim, issued.code, await proofFor(db, poster, claim)]), 'expired')
  await actor(db, requester)
  assert.equal(await scalar(db, 'select public.complete_handover($1)', [claim]), 'completed')
  assert.equal((await db.query('select * from public.get_request_counterparty_contact($1)', [claim])).rows.length, 0, 'completed request must not reveal contact')
  await admin(db)
  assert.equal(await scalar(db, 'select status from public.posts where id=$1', [post]), 'returned')

  // Lost posts reverse the giver and recipient; exercise the QR token path.
  const lostPost = await scalar(db, `insert into public.posts(user_id,type,item,contact,messenger,location,description) values ($1,'lost','Keys','09111111111','Poster account','Campus','A keyring') returning id`, [poster])
  await actor(db, requester)
  const lostClaim = await scalar(db, `select public.create_post_claim_with_contact($1,'I found your keyring','09222222222','Requester account')`, [lostPost])
  await actor(db, poster); await db.query(`select public.transition_post_claim($1,'accept')`, [lostClaim])
  const qr = (await db.query('select * from public.generate_handover_code($1)', [lostClaim])).rows[0]
  await actor(db, requester)
  assert.equal(await scalar(db, 'select public.verify_handover_code($1,null,$2,$3)', [lostClaim, qr.token, await proofFor(db, requester, lostClaim)]), 'verified')
  await actor(db, poster)
  assert.equal(await scalar(db, 'select public.complete_handover($1)', [lostClaim]), 'completed')

  // Brute-force limits survive replacing the code and cancellation hides contacts.
  await admin(db)
  const thirdPost = await scalar(db, `insert into public.posts(user_id,type,item,contact,messenger,location,description) values ($1,'found','Bag','09111111111','Poster account','Campus','A blue bag') returning id`, [poster])
  await actor(db, outsider)
  const thirdClaim = await scalar(db, `select public.create_post_claim_with_contact($1,'This looks like my bag','09333333333','Other account')`, [thirdPost])
  await actor(db, poster); await db.query(`select public.transition_post_claim($1,'accept')`, [thirdClaim])
  await actor(db, outsider); const first = (await db.query('select * from public.generate_handover_code($1)', [thirdClaim])).rows[0]
  await actor(db, poster)
  const wrong = first.code === '999999' ? '999998' : '999999'
  // This giver already had one failed attempt above.
  for (let i = 0; i < 4; i++) assert.equal(await scalar(db, 'select public.verify_handover_code($1,$2,null,$3)', [thirdClaim, wrong, await proofFor(db, poster, thirdClaim)]), 'invalid')
  await admin(db)
  await db.query(`update private.handover_codes set expires_at=now()-interval '1 minute' where claim_id=$1`, [thirdClaim])
  await db.query(`update private.handover_issuance set issued_at=now()-interval '11 minutes' where claim_id=$1`, [thirdClaim])
  await actor(db, outsider)
  await assert.rejects(db.query('select * from public.generate_handover_code($1)', [thirdClaim]), /HANDOVER_CODE_WAIT/)
  await admin(db)
  await db.query(`update private.handover_codes set expires_at=now()-interval '6 minutes' where claim_id=$1`, [thirdClaim])
  await db.query(`update private.handover_issuance set issued_at=now()-interval '16 minutes' where claim_id=$1`, [thirdClaim])
  await actor(db, outsider); const replacement = (await db.query('select * from public.generate_handover_code($1)', [thirdClaim])).rows[0]
  await actor(db, poster)
  assert.equal(await scalar(db, 'select public.verify_handover_code($1,$2,null,$3)', [thirdClaim, replacement.code, await proofFor(db, poster, thirdClaim)]), 'rate_limited')
  await db.query(`select public.transition_post_claim($1,'cancel')`, [thirdClaim])
  assert.equal((await db.query('select * from public.get_request_counterparty_contact($1)', [thirdClaim])).rows.length, 0)
  await admin(db)
  assert.equal(await scalar(db, 'select count(*)::int from private.handover_codes where claim_id=$1', [thirdClaim]), 0)
  await actor(db, outsider); await db.query('select public.request_claim_reopen($1)', [thirdClaim])
  await actor(db, poster); await db.query('select public.respond_claim_reopen($1,true)', [thirdClaim])
  await actor(db, outsider)
  await assert.rejects(db.query('select * from public.generate_handover_code($1)', [thirdClaim]), /HANDOVER_CODE_WAIT/)
  await admin(db)
}

async function exerciseUpgrade() {
  const db = await database()
  try {
    for (const name of migrations.filter(name => name < '20261210000000_secure_handover.sql')) await db.exec(read(`supabase/migrations/${name}`))
    const poster = '20000000-0000-4000-8000-000000000001'; const requester = '20000000-0000-4000-8000-000000000002'
    await db.query(`insert into auth.users(id,email,email_confirmed_at) values ($1,'poster@cvsu.edu.ph',now()),($2,'requester@cvsu.edu.ph',now())`, [poster, requester])
    const post = await scalar(db, `insert into public.posts(user_id,type,item,contact,messenger,location,description) values ($1,'found','Wallet','09111111111','Poster','Campus','Wallet') returning id`, [poster])
    await actor(db, requester); const claim = await scalar(db, `select public.create_post_claim($1,'A distinctive wallet')`, [post])
    await actor(db, poster); await db.query(`select public.transition_post_claim($1,'accept')`, [claim])
    await db.query(`select public.transition_post_claim($1,'confirm')`, [claim])
    await admin(db)
    const before = await scalar(db, `select count(*)::int from public.notifications`)
    for (const name of migrations.filter(name => name >= '20261210000000_secure_handover.sql')) await db.exec(read(`supabase/migrations/${name}`))
    assert.equal(await scalar(db, `select count(*)::int from private.admin_users`), 0, 'seed must not run on an established database')
    assert.equal(await scalar(db, `select count(*)::int from auth.users where email='admin@cvsu.edu.ph'`), 0, 'seed must not create the default account on an established database')
    const upgradedClaim = (await db.query(`select status, poster_confirmed_at, requester_confirmed_at from public.post_claims where id=$1`, [claim])).rows[0]
    assert.equal(upgradedClaim.status, 'accepted'); assert.equal(upgradedClaim.poster_confirmed_at, null); assert.equal(upgradedClaim.requester_confirmed_at, null)
    assert.equal(await scalar(db, `select count(*)::int from public.notifications`), before, 'upgrade must not create false handover notifications')
    await actor(db, requester)
    assert.equal((await db.query('select * from public.get_own_request_contact($1)', [claim])).rows.length, 0)
    await db.query(`select public.set_requester_claim_contact($1,'09222222222','Requester')`, [claim])
    await actor(db, poster)
    assert.equal((await db.query('select * from public.get_request_counterparty_contact($1)', [claim])).rows[0].contact, '09222222222')
    console.log('Existing accepted requests upgrade safely and can add requester contact details.')
  } finally { await db.close() }
}

async function main() {
  const fresh = await database(); const upgraded = await database()
  try {
    await fresh.exec(schema)
    assert.equal(await scalar(fresh, `select count(*)::int from auth.users where email='admin@cvsu.edu.ph' and email_confirmed_at is not null`), 1, 'fresh schema must seed the bootstrap administrator')
    assert.equal(await scalar(fresh, `select extensions.crypt('founditadmin123', encrypted_password) = encrypted_password from auth.users where email='admin@cvsu.edu.ph'`), true, 'seeded administrator password must verify')
    assert.equal(await scalar(fresh, `select count(*)::int from auth.identities i join auth.users u on u.id=i.user_id where u.email='admin@cvsu.edu.ph' and i.provider='email'`), 1, 'seeded administrator must have an email identity')
    assert.equal(await scalar(fresh, `select count(*)::int from private.admin_users a join auth.users u on u.id=a.user_id where u.email='admin@cvsu.edu.ph' and a.revoked_at is null`), 1, 'seeded administrator must be granted admin access')
    for (const migration of migrations) await upgraded.exec(read(`supabase/migrations/${migration}`))
    assert.deepEqual(await snapshot(fresh), await snapshot(upgraded), 'fresh schema differs from migrations')
    console.log(`Fresh schema matches ${migrations.length} migrations (objects, definitions, policies and grants).`)
    await exercise(fresh); await exercise(upgraded)
    console.log('Verified request contacts, permissions, handover code, replay and completion on both paths.')
    await exerciseUpgrade()
    for (const db of [fresh, upgraded]) {
      await db.exec(teardown)
      assert.equal(await scalar(db, `select to_regclass('public.post_claims') is null and to_regclass('private.handover_codes') is null and to_regclass('private.requester_claim_contact') is null`), true)
      assert.equal(await scalar(db, `select to_regclass('public.unrelated_validation_object') is not null and to_regclass('auth.users') is not null and to_regclass('storage.buckets') is not null`), true)
      assert.equal(await scalar(db, `select string_agg(id, ',' order by id) from storage.buckets`), 'avatars,handover-proofs,post-images', 'teardown must preserve app buckets')
      assert.equal(await scalar(db, `select count(*)::int from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='private' and c.relkind in ('r','p','S')`), 0, 'teardown left private tables or sequences')
      assert.equal(await scalar(db, `select count(*)::int from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private')`), 0, 'teardown left app functions')
      await db.exec(teardown)
      await db.exec(schema)
      assert.equal(await scalar(db, `select to_regclass('public.post_claims') is not null and to_regclass('private.requester_claim_contact') is not null`), true)
    }
    console.log('Teardown, repeated teardown, preservation of shared objects and rebuild passed on both paths.')
  } finally { await fresh.close(); await upgraded.close() }
}
module.exports = { database, read, actor, admin, scalar, migrations, proofFor }
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1 })
