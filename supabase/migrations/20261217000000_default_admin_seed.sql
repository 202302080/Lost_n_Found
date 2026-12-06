begin;

-- Development bootstrap administrator. This seed runs only on a brand-new
-- database: it skips when an administrator already exists or when any account
-- has already been created, so applying migrations to a live project never
-- introduces an account with known credentials.
--
-- The credentials below are intentionally simple for first setup and are
-- present in the repository. Change the password immediately after signing in.
-- Do not keep this account enabled with the default password in production.
--
-- To rebuild a fresh database without this account, run this first in the same
-- SQL Editor session:
--   set app.seed_default_admin = 'off';

create extension if not exists pgcrypto with schema extensions;

do $$
declare
  v_email text := 'admin@cvsu.edu.ph';
  v_password text := 'founditadmin123';
  v_user_id uuid;
begin
  if exists (select 1 from private.admin_users where revoked_at is null) then
    return;
  end if;

  if exists (select 1 from public.profiles) then
    return;
  end if;

  if coalesce(current_setting('app.seed_default_admin', true), 'on') = 'off' then
    return;
  end if;

  select id into v_user_id
  from auth.users
  where lower(email) = lower(v_email)
  order by created_at
  limit 1;

  if v_user_id is null then
    v_user_id := gen_random_uuid();
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      confirmation_token, email_change, email_change_token_new, recovery_token,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at
    ) values (
      '00000000-0000-0000-0000-000000000000', v_user_id, 'authenticated', 'authenticated',
      v_email, extensions.crypt(v_password, extensions.gen_salt('bf', 10)), now(),
      '', '', '', '',
      '{"provider":"email","providers":["email"]}'::jsonb,
      '{"first_name":"Admin","last_name":"Account"}'::jsonb,
      now(), now()
    );
  else
    update auth.users
    set email_confirmed_at = coalesce(email_confirmed_at, now()),
        encrypted_password = extensions.crypt(v_password, extensions.gen_salt('bf', 10)),
        updated_at = now()
    where id = v_user_id;
  end if;

  insert into public.profiles (id, first_name, last_name)
  values (v_user_id, 'Admin', 'Account')
  on conflict (id) do nothing;

  if not exists (
    select 1 from auth.identities
    where user_id = v_user_id and provider = 'email'
  ) then
    insert into auth.identities (
      id, user_id, provider, provider_id, identity_data,
      last_sign_in_at, created_at, updated_at
    ) values (
      gen_random_uuid(), v_user_id, 'email', v_user_id::text,
      jsonb_build_object(
        'sub', v_user_id::text,
        'email', v_email,
        'email_verified', true,
        'phone_verified', false
      ),
      now(), now(), now()
    );
  end if;

  insert into private.admin_users (user_id, granted_by)
  values (v_user_id, null)
  on conflict (user_id) do update
  set revoked_at = null, revoked_by = null, granted_at = now();
end $$;

commit;
