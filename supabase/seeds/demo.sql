begin;

-- Development-only demo data. This file is deliberately separate from
-- schema.sql and migrations/ so production rebuilds never contain it.
-- Apply manually in the Supabase SQL Editor after the schema.
-- Remove it with demo_cleanup.sql.
--
-- Demo password for every demo account: demo12345
-- Demo accounts use demo.*@cvsu.edu.ph and fixed UUIDs.
-- The file is idempotent: running it again leaves the same rows.

create extension if not exists pgcrypto with schema extensions;

-- 1. Demo accounts. The profile trigger creates profiles from metadata.
do $$
declare
  v_password text := 'demo12345';
  r record;
begin
  for r in
    select * from (values
      ('d0000000-0000-4000-8000-000000000001'::uuid, 'demo.maria@cvsu.edu.ph'::text, 'Maria'::text, 'Santos'::text),
      ('d0000000-0000-4000-8000-000000000002'::uuid, 'demo.jose@cvsu.edu.ph', 'Jose', 'Dela Cruz'),
      ('d0000000-0000-4000-8000-000000000003'::uuid, 'demo.ana@cvsu.edu.ph', 'Ana', 'Reyes'),
      ('d0000000-0000-4000-8000-000000000004'::uuid, 'demo.carlo@cvsu.edu.ph', 'Carlo', 'Mendoza'),
      ('d0000000-0000-4000-8000-000000000005'::uuid, 'demo.liza@cvsu.edu.ph', 'Liza', 'Navarro'),
      ('d0000000-0000-4000-8000-000000000006'::uuid, 'demo.paolo@cvsu.edu.ph', 'Paolo', 'Garcia'),
      ('d0000000-0000-4000-8000-000000000007'::uuid, 'demo.bea@cvsu.edu.ph', 'Bea', 'Villanueva'),
      ('d0000000-0000-4000-8000-000000000008'::uuid, 'demo.miguel@cvsu.edu.ph', 'Miguel', 'Torres')
    ) as t(id, email, first_name, last_name)
  loop
    if exists (
      select 1 from auth.users
      where lower(email) = lower(r.email) and id <> r.id
    ) then
      raise exception 'Demo email % is already used by another account.', r.email;
    end if;

    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      confirmation_token, email_change, email_change_token_new, recovery_token,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at
    ) values (
      '00000000-0000-0000-0000-000000000000', r.id, 'authenticated', 'authenticated',
      r.email, extensions.crypt(v_password, extensions.gen_salt('bf', 10)), now(),
      '', '', '', '',
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('first_name', r.first_name, 'last_name', r.last_name),
      now(), now()
    )
    on conflict (id) do nothing;

    -- Recreate the profile if the app tables were dropped and rebuilt while
    -- the Auth users were preserved.
    insert into public.profiles (id, first_name, last_name, avatar_path)
    values (r.id, r.first_name, r.last_name, r.id::text || '/' || r.id::text || '.jpg')
    on conflict (id) do update
      set avatar_path = coalesce(public.profiles.avatar_path, excluded.avatar_path);

    insert into auth.identities (
      id, user_id, provider, provider_id, identity_data,
      last_sign_in_at, created_at, updated_at
    ) values (
      ('d1000000-0000-4000-8000-' || right(r.id::text, 12))::uuid,
      r.id, 'email', r.id::text,
      jsonb_build_object(
        'sub', r.id::text,
        'email', r.email,
        'email_verified', true,
        'phone_verified', false
      ),
      now(), now(), now()
    )
    on conflict do nothing;
  end loop;
end $$;

-- 2. Posts: 7 found and 6 lost. One found post is already returned.
insert into public.posts (id, user_id, type, item, contact, messenger, location, latitude, longitude, description, status, image_paths)
values
  ('e0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'found', 'Black wallet', '09170000001', 'Maria Santos', 'Library lobby', 14.1995, 120.8818, 'Found a black wallet near the library entrance. Message me with the details to claim.', 'active', array['d0000000-0000-4000-8000-000000000001/e0000000-0000-4000-8000-000000000001.png']),
  ('e0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000003', 'found', 'Blue umbrella', '09170000003', 'Ana Reyes', 'Cafeteria', 14.1988, 120.8825, 'Found a blue umbrella at the cafeteria after lunch. Describe the handle to claim.', 'active', array['d0000000-0000-4000-8000-000000000003/e0000000-0000-4000-8000-000000000002.png']),
  ('e0000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000004', 'found', 'Scientific calculator', '09170000004', 'Carlo Mendoza', 'Engineering Building', 14.1978, 120.8832, 'Found a scientific calculator in Room 204. Tell me the brand and name on it.', 'active', array[]::text[]),
  ('e0000000-0000-4000-8000-000000000004', 'd0000000-0000-4000-8000-000000000005', 'found', 'Student ID', '09170000005', 'Liza Navarro', 'Administration Building', 14.1992, 120.8810, 'Found a student ID near the registrar. Message me with the name and student number.', 'active', array[]::text[]),
  ('e0000000-0000-4000-8000-000000000005', 'd0000000-0000-4000-8000-000000000007', 'found', 'White earphones', '09170000007', 'Bea Villanueva', 'Gym', 14.2015, 120.8822, 'Found white earphones near the bleachers after PE class.', 'active', array['d0000000-0000-4000-8000-000000000007/e0000000-0000-4000-8000-000000000005.png']),
  ('e0000000-0000-4000-8000-000000000006', 'd0000000-0000-4000-8000-000000000008', 'found', 'Blue water bottle', '09170000008', 'Miguel Torres', 'Science Building', 14.1982, 120.8815, 'Found a dark blue water bottle with stickers on the lid.', 'active', array['d0000000-0000-4000-8000-000000000008/e0000000-0000-4000-8000-000000000006.png']),
  ('e0000000-0000-4000-8000-000000000007', 'd0000000-0000-4000-8000-000000000005', 'found', 'ID lace', '09170000005', 'Liza Navarro', 'Student Center', 14.2002, 120.8828, 'Found a maroon ID lace near the student center.', 'returned', array[]::text[]),
  ('e0000000-0000-4000-8000-000000000008', 'd0000000-0000-4000-8000-000000000002', 'lost', 'Phone', '09170000002', 'Jose Dela Cruz', 'Gym', 14.2017, 120.8820, 'Lost my phone after PE class. It has a black case and a cracked screen protector.', 'active', array['d0000000-0000-4000-8000-000000000002/e0000000-0000-4000-8000-000000000008.png']),
  ('e0000000-0000-4000-8000-000000000009', 'd0000000-0000-4000-8000-000000000006', 'lost', 'Gray backpack', '09170000006', 'Paolo Garcia', 'Cafeteria', 14.1989, 120.8827, 'Lost my gray backpack with a laptop inside. Please message if you saw it.', 'active', array['d0000000-0000-4000-8000-000000000006/e0000000-0000-4000-8000-000000000009.png']),
  ('e0000000-0000-4000-8000-000000000010', 'd0000000-0000-4000-8000-000000000001', 'lost', 'Green notebook', '09170000001', 'Maria Santos', 'Library', 14.1996, 120.8816, 'Lost my green notebook with class notes. It has my name on the first page.', 'active', array['d0000000-0000-4000-8000-000000000001/e0000000-0000-4000-8000-000000000010.png']),
  ('e0000000-0000-4000-8000-000000000011', 'd0000000-0000-4000-8000-000000000003', 'lost', 'Navy jacket', '09170000003', 'Ana Reyes', 'Engineering Building', 14.1976, 120.8834, 'Lost my navy blue jacket in the lecture hall. It has a small tear on the sleeve.', 'active', array['d0000000-0000-4000-8000-000000000003/e0000000-0000-4000-8000-000000000011.png']),
  ('e0000000-0000-4000-8000-000000000012', 'd0000000-0000-4000-8000-000000000004', 'lost', 'USB flash drive', '09170000004', 'Carlo Mendoza', 'Computer Laboratory', 14.1984, 120.8820, 'Lost a silver USB flash drive with a red lanyard.', 'active', array['d0000000-0000-4000-8000-000000000004/e0000000-0000-4000-8000-000000000012.png']),
  ('e0000000-0000-4000-8000-000000000013', 'd0000000-0000-4000-8000-000000000005', 'lost', 'Eyeglasses', '09170000005', 'Liza Navarro', 'Student Center', 14.2004, 120.8826, 'Lost my black-framed eyeglasses in a clear case.', 'active', array['d0000000-0000-4000-8000-000000000005/e0000000-0000-4000-8000-000000000013.png'])
on conflict (id) do nothing;

-- 3. Requests: 3 pending, 2 accepted, 1 completed and 1 cancelled.
insert into public.post_claims (
  id, post_id, poster_id, requester_id, details, status,
  poster_confirmed_at, requester_confirmed_at, created_at, updated_at
)
values
  ('f0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000003',
   'It has a small scratch on the back and a blue sticker inside.', 'pending', null, null,
   now() - interval '3 hours', now() - interval '3 hours'),
  ('f0000000-0000-4000-8000-000000000002', 'e0000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000004', 'd0000000-0000-4000-8000-000000000002',
   'It is a Casio fx-991EX with my initials JDC on the back.', 'pending', null, null,
   now() - interval '5 hours', now() - interval '5 hours'),
  ('f0000000-0000-4000-8000-000000000003', 'e0000000-0000-4000-8000-000000000008', 'd0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000001',
   'I found a black phone near the gym. Can you describe the lock screen?', 'pending', null, null,
   now() - interval '8 hours', now() - interval '8 hours'),
  ('f0000000-0000-4000-8000-000000000004', 'e0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000006',
   'It is a folding blue umbrella with a wooden handle and a small tear on the canopy.', 'accepted', null, null,
   now() - interval '1 day', now() - interval '1 day'),
  ('f0000000-0000-4000-8000-000000000005', 'e0000000-0000-4000-8000-000000000006', 'd0000000-0000-4000-8000-000000000008', 'd0000000-0000-4000-8000-000000000007',
   'It is dark blue with a cat sticker and a dent near the base.', 'accepted', null, null,
   now() - interval '2 days', now() - interval '2 days'),
  ('f0000000-0000-4000-8000-000000000006', 'e0000000-0000-4000-8000-000000000007', 'd0000000-0000-4000-8000-000000000005', 'd0000000-0000-4000-8000-000000000004',
   'I can pick it up at the student center. It has a maroon lace with a small keychain.', 'completed',
   now() - interval '2 days', now() - interval '2 days', now() - interval '5 days', now() - interval '2 days'),
  ('f0000000-0000-4000-8000-000000000007', 'e0000000-0000-4000-8000-000000000009', 'd0000000-0000-4000-8000-000000000006', 'd0000000-0000-4000-8000-000000000005',
   'I might have seen a gray backpack near the cafeteria entrance.', 'cancelled', null, null,
   now() - interval '1 day', now() - interval '1 day')
on conflict (id) do nothing;

insert into private.requester_claim_contact (claim_id, contact, messenger)
values
  ('f0000000-0000-4000-8000-000000000001', '09170000003', 'Ana Reyes'),
  ('f0000000-0000-4000-8000-000000000002', '09170000002', 'Jose Dela Cruz'),
  ('f0000000-0000-4000-8000-000000000003', '09170000001', 'Maria Santos'),
  ('f0000000-0000-4000-8000-000000000004', '09170000006', 'Paolo Garcia'),
  ('f0000000-0000-4000-8000-000000000005', '09170000007', 'Bea Villanueva'),
  ('f0000000-0000-4000-8000-000000000006', '09170000004', 'Carlo Mendoza'),
  ('f0000000-0000-4000-8000-000000000007', '09170000005', 'Liza Navarro')
on conflict (claim_id) do nothing;

-- 4. Two messages on the accepted umbrella request. The first is reported.
insert into public.claim_messages (id, claim_id, sender_id, body, created_at)
values
  ('f1000000-0000-4000-8000-000000000001', 'f0000000-0000-4000-8000-000000000004', 'd0000000-0000-4000-8000-000000000003',
   'Hi Paolo, I have the umbrella. Send me 200 pesos first and I will meet you at the cafeteria.', now() - interval '1 day'),
  ('f1000000-0000-4000-8000-000000000002', 'f0000000-0000-4000-8000-000000000004', 'd0000000-0000-4000-8000-000000000006',
   'I can meet at the cafeteria instead. Please do not ask for payment before the handover.', now() - interval '23 hours')
on conflict (id) do nothing;

-- 5. Reports and one handover appeal.
insert into public.post_reports (id, post_id, reporter_id, reason, created_at)
values
  ('a0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-000000000006', 'd0000000-0000-4000-8000-000000000005',
   'The contact details look suspicious.', now() - interval '6 hours'),
  ('a0000000-0000-4000-8000-000000000002', 'e0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000004',
   'This listing looks like a duplicate of another found wallet.', now() - interval '4 hours'),
  ('a0000000-0000-4000-8000-000000000003', 'e0000000-0000-4000-8000-000000000009', 'd0000000-0000-4000-8000-000000000007',
   'The description does not match the lost item.', now() - interval '2 hours')
on conflict (id) do nothing;

insert into public.chat_reports (
  id, claim_id, reporter_id, reported_user_id, message_id,
  content_kind, content_snapshot, reason, created_at
)
values (
  'a1000000-0000-4000-8000-000000000001',
  'f0000000-0000-4000-8000-000000000004',
  'd0000000-0000-4000-8000-000000000006',
  'd0000000-0000-4000-8000-000000000003',
  'f1000000-0000-4000-8000-000000000001',
  'message',
  'Hi Paolo, I have the umbrella. Send me 200 pesos first and I will meet you at the cafeteria.',
  'The poster asked for payment before returning the item.',
  now() - interval '20 hours'
)
on conflict (id) do nothing;

insert into private.handover_appeals (id, claim_id, requester_id, explanation, status, created_at)
values (
  'a2000000-0000-4000-8000-000000000001',
  'f0000000-0000-4000-8000-000000000004',
  'd0000000-0000-4000-8000-000000000006',
  'The poster asked for payment before handover and has not agreed to meet on campus.',
  'submitted',
  now() - interval '18 hours'
)
on conflict (id) do nothing;

-- 6. Give the queue a mix of statuses and an internal/reporter conversation.
-- Only applies while the case is still submitted, so rerunning the seed never
-- overwrites a decision made by a real administrator.
do $$
declare
  v_admin uuid;
  v_case_in_review uuid;
  v_case_resolved uuid;
begin
  select id into v_admin
  from auth.users
  where lower(email) = 'admin@cvsu.edu.ph'
  order by created_at
  limit 1;

  if v_admin is null then
    return;
  end if;

  select id into v_case_in_review
  from private.moderation_cases
  where post_report_id = 'a0000000-0000-4000-8000-000000000001';

  select id into v_case_resolved
  from private.moderation_cases
  where post_report_id = 'a0000000-0000-4000-8000-000000000002';

  if v_case_in_review is not null then
    update private.moderation_cases
    set status = 'in_review',
        priority = 'high',
        version = version + 1
    where id = v_case_in_review and status = 'submitted';

    insert into private.moderation_comments (id, case_id, author_id, body, visibility)
    values
      ('a3000000-0000-4000-8000-000000000001', v_case_in_review, v_admin,
       'Demo note: checking the report details and the account history.', 'internal'),
      ('a3000000-0000-4000-8000-000000000002', v_case_in_review, v_admin,
       'Thanks for your report. We are reviewing this and will follow up here.', 'reporter')
    on conflict (id) do nothing;

    if not exists (
      select 1 from private.admin_audit_log
      where case_id = v_case_in_review and action = 'case_updated'
    ) then
      insert into private.admin_audit_log (actor_id, action, entity_type, entity_id, case_id, detail, created_at)
      values
        (v_admin, 'case_updated', 'moderation_case', v_case_in_review, v_case_in_review,
         jsonb_build_object('status', 'in_review', 'priority', 'high', 'demo', true), now() - interval '2 hours'),
        (v_admin, 'note_added', 'moderation_case', v_case_in_review, v_case_in_review,
         jsonb_build_object('visibility', 'internal', 'demo', true), now() - interval '90 minutes'),
        (v_admin, 'reporter_replied', 'moderation_case', v_case_in_review, v_case_in_review,
         jsonb_build_object('visibility', 'reporter', 'demo', true), now() - interval '1 hour');
    end if;
  end if;

  if v_case_resolved is not null then
    update private.moderation_cases
    set status = 'resolved',
        outcome = 'no_action',
        priority = 'normal',
        resolved_at = now(),
        resolved_by = v_admin,
        version = version + 1
    where id = v_case_resolved and status = 'submitted';

    insert into private.moderation_comments (id, case_id, author_id, body, visibility)
    values
      ('a3000000-0000-4000-8000-000000000003', v_case_resolved, v_admin,
       'We reviewed this report and did not find a policy violation.', 'reporter')
    on conflict (id) do nothing;

    if not exists (
      select 1 from private.admin_audit_log
      where case_id = v_case_resolved and action = 'case_updated'
    ) then
      insert into private.admin_audit_log (actor_id, action, entity_type, entity_id, case_id, detail, created_at)
      values
        (v_admin, 'case_updated', 'moderation_case', v_case_resolved, v_case_resolved,
         jsonb_build_object('status', 'resolved', 'outcome', 'no_action', 'demo', true), now() - interval '30 minutes'),
        (v_admin, 'reporter_replied', 'moderation_case', v_case_resolved, v_case_resolved,
         jsonb_build_object('visibility', 'reporter', 'demo', true), now() - interval '25 minutes');
    end if;
  end if;
end $$;

commit;
