begin;

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- Existing partial confirmations predate code verification and must start again.
alter table public.post_claims disable trigger notify_claim_activity;
update public.post_claims set poster_confirmed_at = null, requester_confirmed_at = null
  where status = 'accepted' and (poster_confirmed_at is not null or requester_confirmed_at is not null);
alter table public.post_claims enable trigger notify_claim_activity;

create table private.handover_codes (
  claim_id uuid primary key references public.post_claims(id) on delete cascade,
  recipient_id uuid not null,
  salt text not null,
  code_hash bytea not null,
  token_hash bytea not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  verified_at timestamptz
);
create table private.handover_attempts (actor_id uuid not null, attempted_at timestamptz not null default now());
create index handover_attempts_actor_time on private.handover_attempts(actor_id, attempted_at desc);
create table private.handover_issuance (actor_id uuid not null, issued_at timestamptz not null default now());
create index handover_issuance_actor_time on private.handover_issuance(actor_id, issued_at desc);
revoke all on private.handover_codes, private.handover_attempts, private.handover_issuance from public, anon, authenticated;

-- Retain the existing transition logic for non-confirm actions, inaccessible to clients.
alter function public.transition_post_claim(uuid,text) rename to transition_post_claim_legacy;
revoke all on function public.transition_post_claim_legacy(uuid,text) from public, anon, authenticated;
create function public.transition_post_claim(p_claim_id uuid, p_action text)
returns text language plpgsql security definer set search_path = '' as $$
begin
  if p_action = 'confirm' then raise exception 'Use the secure handover confirmation.'; end if;
  return public.transition_post_claim_legacy(p_claim_id, p_action);
end; $$;

create function public.generate_handover_code(p_claim_id uuid)
returns table (code text, token text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare c public.post_claims%rowtype; p public.posts%rowtype; post_uuid uuid; recipient uuid; secret text; random_code text; random_token text; expiry timestamptz; t timestamptz := clock_timestamp();
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('handover-issue:' || auth.uid()::text, 0));
  select post_id into post_uuid from public.post_claims where id = p_claim_id;
  if post_uuid is null then raise exception 'Request not found.'; end if;
  select * into p from public.posts where id = post_uuid for update;
  select * into c from public.post_claims where id = p_claim_id for update;
  recipient := case when p.type = 'lost' then c.poster_id else c.requester_id end;
  if c.status <> 'accepted' or p.status <> 'active' or auth.uid() <> recipient then raise exception 'This handover is unavailable.'; end if;
  if c.poster_confirmed_at is not null or c.requester_confirmed_at is not null then raise exception 'The handover has already been verified.'; end if;
  delete from private.handover_issuance where actor_id = auth.uid() and issued_at < t - interval '1 hour';
  if exists (select 1 from private.handover_issuance where actor_id = auth.uid() and issued_at > t - interval '30 seconds') or
    (select count(*) from private.handover_issuance where actor_id = auth.uid()) >= 5 then raise exception 'Please wait before generating another handover code.'; end if;
  secret := gen_random_uuid()::text || gen_random_uuid()::text;
  random_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  random_code := lpad(((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::bigint % 1000000)::text), 6, '0');
  expiry := t + interval '10 minutes';
  insert into private.handover_codes(claim_id, recipient_id, salt, code_hash, token_hash, created_at, expires_at, verified_at)
    values (c.id, recipient, secret, extensions.digest(secret || random_code, 'sha256'), extensions.digest(secret || random_token, 'sha256'), t, expiry, null)
    on conflict (claim_id) do update set recipient_id = excluded.recipient_id, salt = excluded.salt, code_hash = excluded.code_hash, token_hash = excluded.token_hash, created_at = excluded.created_at, expires_at = excluded.expires_at, verified_at = null;
  insert into private.handover_issuance(actor_id, issued_at) values (auth.uid(), t);
  return query select random_code, random_token, expiry;
end; $$;

create function public.verify_handover_code(p_claim_id uuid, p_code text default null, p_token text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare c public.post_claims%rowtype; p public.posts%rowtype; h private.handover_codes%rowtype; post_uuid uuid; recipient uuid; t timestamptz := clock_timestamp(); valid boolean;
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('handover-attempt:' || auth.uid()::text, 0));
  select post_id into post_uuid from public.post_claims where id = p_claim_id;
  if post_uuid is null then raise exception 'Request not found.'; end if;
  select * into p from public.posts where id = post_uuid for update;
  select * into c from public.post_claims where id = p_claim_id for update;
  recipient := case when p.type = 'lost' then c.poster_id else c.requester_id end;
  if c.status <> 'accepted' or p.status <> 'active' or auth.uid() not in (c.poster_id, c.requester_id) or auth.uid() = recipient then raise exception 'This handover is unavailable.'; end if;
  delete from private.handover_attempts where actor_id = auth.uid() and attempted_at < t - interval '10 minutes';
  if (select count(*) from private.handover_attempts where actor_id = auth.uid()) >= 5 then return 'rate_limited'; end if;
  select * into h from private.handover_codes where claim_id = c.id for update;
  if not found or h.expires_at <= t or h.verified_at is not null then return 'expired'; end if;
  valid := (p_code ~ '^[0-9]{6}$' and p_token is null and extensions.digest(h.salt || p_code, 'sha256') = h.code_hash)
    or (p_token ~ '^[0-9a-f]{64}$' and p_code is null and extensions.digest(h.salt || p_token, 'sha256') = h.token_hash);
  if not coalesce(valid, false) then insert into private.handover_attempts(actor_id, attempted_at) values (auth.uid(), t); return 'invalid'; end if;
  update private.handover_codes set verified_at = t where claim_id = c.id;
  perform public.transition_post_claim_legacy(c.id, 'confirm');
  return 'verified';
end; $$;

create function public.complete_handover(p_claim_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare c public.post_claims%rowtype; p public.posts%rowtype; post_uuid uuid; recipient uuid;
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  select post_id into post_uuid from public.post_claims where id = p_claim_id;
  if post_uuid is null then raise exception 'Request not found.'; end if;
  select * into p from public.posts where id = post_uuid for update;
  select * into c from public.post_claims where id = p_claim_id for update;
  recipient := case when p.type = 'lost' then c.poster_id else c.requester_id end;
  if c.status <> 'accepted' or p.status <> 'active' or auth.uid() <> recipient or not exists (select 1 from private.handover_codes where claim_id = c.id and recipient_id = recipient and verified_at is not null) then raise exception 'This handover is unavailable.'; end if;
  return public.transition_post_claim_legacy(c.id, 'confirm');
end; $$;

create function private.clear_handover_code() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status <> 'accepted' then delete from private.handover_codes where claim_id = new.id; end if;
  return new;
end; $$;
create trigger clear_handover_code after update of status on public.post_claims for each row execute function private.clear_handover_code();
revoke all on function private.clear_handover_code() from public, anon, authenticated;
revoke all on function public.transition_post_claim(uuid,text), public.generate_handover_code(uuid), public.verify_handover_code(uuid,text,text), public.complete_handover(uuid) from public, anon;
grant execute on function public.transition_post_claim(uuid,text), public.generate_handover_code(uuid), public.verify_handover_code(uuid,text,text), public.complete_handover(uuid) to authenticated;

do $$ begin
  if exists (select 1 from pg_catalog.pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_catalog.pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'post_claims') then
    alter publication supabase_realtime add table public.post_claims;
  end if;
end $$;
commit;
