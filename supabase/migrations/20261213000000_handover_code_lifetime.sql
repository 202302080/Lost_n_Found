begin;

-- Keep issuance history separate from the code so cancellation cannot reset the cooldown.
alter table private.handover_issuance add column claim_id uuid references public.post_claims(id) on delete cascade;
update private.handover_issuance i set claim_id = h.claim_id
  from private.handover_codes h where i.actor_id = h.recipient_id and i.issued_at = h.created_at;
create index handover_issuance_claim_time on private.handover_issuance(claim_id, issued_at desc);

create function public.get_handover_code_status(p_claim_id uuid)
returns table(expires_at timestamptz, next_available_at timestamptz, verified boolean, server_time timestamptz)
language plpgsql security definer set search_path = '' as $$
declare c public.post_claims%rowtype; p public.posts%rowtype; recipient uuid; h private.handover_codes%rowtype; next_issue timestamptz; t timestamptz := clock_timestamp();
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  select * into c from public.post_claims where id = p_claim_id;
  if not found then raise exception 'This handover is unavailable.'; end if;
  select * into p from public.posts where id = c.post_id;
  recipient := case when p.type = 'lost' then c.poster_id else c.requester_id end;
  if c.status <> 'accepted' or p.status <> 'active' or auth.uid() <> recipient then raise exception 'This handover is unavailable.'; end if;
  select * into h from private.handover_codes where claim_id = c.id;
  select max(i.issued_at) + interval '15 minutes' into next_issue from private.handover_issuance i where i.claim_id = c.id;
  -- Older active codes are included even if their issuance history predates this migration.
  next_issue := greatest(next_issue, h.expires_at + interval '5 minutes');
  return query select h.expires_at, next_issue, h.verified_at is not null, t;
end; $$;

create or replace function public.generate_handover_code(p_claim_id uuid)
returns table (code text, token text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare c public.post_claims%rowtype; p public.posts%rowtype; h private.handover_codes%rowtype; post_uuid uuid; recipient uuid; secret text; random_code text; random_token text; expiry timestamptz; next_issue timestamptz; t timestamptz := clock_timestamp();
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('handover-issue:' || auth.uid()::text, 0));
  select post_id into post_uuid from public.post_claims where id = p_claim_id;
  if post_uuid is null then raise exception 'Request not found.'; end if;
  select * into p from public.posts where id = post_uuid for update;
  select * into c from public.post_claims where id = p_claim_id for update;
  if not found then raise exception 'This handover is unavailable.'; end if;
  recipient := case when p.type = 'lost' then c.poster_id else c.requester_id end;
  if c.status <> 'accepted' or p.status <> 'active' or auth.uid() <> recipient then raise exception 'This handover is unavailable.'; end if;
  if c.poster_confirmed_at is not null or c.requester_confirmed_at is not null then raise exception 'The handover has already been verified.'; end if;
  select * into h from private.handover_codes where claim_id = c.id for update;
  select max(i.issued_at) + interval '15 minutes' into next_issue from private.handover_issuance i where i.claim_id = c.id;
  next_issue := greatest(next_issue, h.expires_at + interval '5 minutes');
  if next_issue > t then raise exception 'HANDOVER_CODE_WAIT'; end if;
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
  insert into private.handover_issuance(actor_id, claim_id, issued_at) values (auth.uid(), c.id, t);
  return query select random_code, random_token, expiry;
end; $$;

revoke all on function public.get_handover_code_status(uuid) from public, anon, authenticated;
grant execute on function public.get_handover_code_status(uuid) to authenticated;
commit;
