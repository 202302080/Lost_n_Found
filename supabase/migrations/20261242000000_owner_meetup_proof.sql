begin;
-- Handover order: request sent -> poster accepts -> proof of meetup -> handed over.
-- The owner (the person who lost the item) takes 1-3 meetup photos before their
-- handover code is issued. The finder scans or enters that code, which locks the
-- photos and completes the handover in one step. Handovers already verified by
-- the finder under the earlier order still finish with complete_handover.

-- The owner receives the item: the poster of a lost post, the requester on a found post.
create function private.handover_owner(p_claim_id uuid) returns uuid language sql stable security definer set search_path = '' as $$
  select case when p.type = 'lost' then c.poster_id else c.requester_id end
  from public.post_claims c join public.posts p on p.id = c.post_id
  where c.id = p_claim_id;
$$;
revoke all on function private.handover_owner(uuid) from public, anon, authenticated;

-- Meetup photos and an optional owner message wait with the issued code until it is verified.
alter table private.handover_codes
  add column proof_paths text[] check (proof_paths is null or cardinality(proof_paths) between 1 and 3),
  add column owner_note text check (owner_note is null or char_length(owner_note) between 1 and 500);

-- Only the owner may upload meetup photos now.
create or replace function private.can_upload_handover_proof(p_name text) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.is_verified_cvsu_user(), false)
    and not coalesce(private.is_account_limited(), false)
    and (storage.foldername(p_name))[1] = (select auth.uid())::text
    and exists (
      select 1 from public.post_claims c join public.posts p on p.id = c.post_id
      where c.id::text = (storage.foldername(p_name))[2]
        and c.status = 'accepted' and p.status = 'active'
        and (select auth.uid()) = case when p.type = 'lost' then c.poster_id else c.requester_id end
    );
$$;
-- Photos attached to an issued code cannot be removed before the code is used or replaced.
create or replace function private.can_delete_handover_proof(p_name text) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.is_verified_cvsu_user(), false)
    and (storage.foldername(p_name))[1] = (select auth.uid())::text
    and not exists (select 1 from private.handover_proofs h where h.image_paths @> array[p_name])
    and not exists (select 1 from private.handover_codes k where k.proof_paths @> array[p_name]);
$$;

-- Notes in one transaction keep the order they were written in.
create or replace function private.add_action_note(p_claim_id uuid, p_kind text, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.post_claims%rowtype; sender uuid := auth.uid();
begin
  if p_note is null or trim(p_note) = '' then return; end if;
  if char_length(trim(p_note)) > 500 then raise exception 'ACTION_NOTE_TOO_LONG'; end if;
  if coalesce(private.is_account_limited(), false) then raise exception 'ACTION_NOTE_RESTRICTED'; end if;
  select * into c from public.post_claims where id = p_claim_id;
  if not found or sender is null or sender not in (c.poster_id, c.requester_id) then raise exception 'Request not found.'; end if;
  if private.communication_blocked(c.poster_id, c.requester_id) then raise exception 'ACTION_NOTE_BLOCKED'; end if;
  insert into public.claim_messages(claim_id, sender_id, body, action_kind, created_at)
    values (c.id, sender, private.mask_chat_profanity(trim(p_note)), p_kind, clock_timestamp());
end; $$;

-- Issuing a code now requires the owner's meetup photos.
alter function public.generate_handover_code(uuid) rename to generate_handover_code_without_proof;
revoke all on function public.generate_handover_code_without_proof(uuid) from public, anon, authenticated;

create function public.generate_handover_code(p_claim_id uuid, p_proof_paths text[] default null, p_note text default null)
returns table (code text, token text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare v_path text; v_prefix text; v_paths text[]; v_existing text[]; v_note text := nullif(trim(p_note), ''); r record;
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if private.handover_owner(p_claim_id) is distinct from auth.uid() then raise exception 'This handover is unavailable.'; end if;
  perform private.require_safe_claim(p_claim_id);
  perform private.check_action_note(v_note);
  if v_note is not null then
    if coalesce(private.is_account_limited(), false) then raise exception 'ACTION_NOTE_RESTRICTED'; end if;
  end if;
  select k.proof_paths into v_existing from private.handover_codes k where k.claim_id = p_claim_id and k.verified_at is null;
  -- A new code may reuse the photos attached to the previous one.
  v_paths := coalesce(nullif(p_proof_paths, '{}'::text[]), v_existing);
  if v_paths is null or cardinality(v_paths) = 0 then raise exception 'HANDOVER_PROOF_REQUIRED'; end if;
  if cardinality(v_paths) > 3 or (select count(distinct x) from unnest(v_paths) x) <> cardinality(v_paths) then raise exception 'HANDOVER_PROOF_INVALID'; end if;
  v_prefix := auth.uid()::text || '/' || p_claim_id::text || '/';
  foreach v_path in array v_paths loop
    if v_path is null or left(v_path, length(v_prefix)) <> v_prefix
      or not exists (select 1 from storage.objects o where o.bucket_id = 'handover-proofs' and o.name = v_path)
      or exists (select 1 from private.handover_proofs h where h.image_paths @> array[v_path]) then
      raise exception 'HANDOVER_PROOF_INVALID';
    end if;
  end loop;
  select * into r from public.generate_handover_code_without_proof(p_claim_id) g;
  update private.handover_codes k set proof_paths = v_paths, owner_note = coalesce(v_note, k.owner_note) where k.claim_id = p_claim_id;
  return query select r.code, r.token, r.expires_at;
end; $$;
revoke all on function public.generate_handover_code(uuid, text[], text) from public, anon;
grant execute on function public.generate_handover_code(uuid, text[], text) to authenticated;

-- The owner's sheet shows how many meetup photos the current code carries.
alter function public.get_handover_code_status(uuid) rename to get_handover_code_status_without_proof;
revoke all on function public.get_handover_code_status_without_proof(uuid) from public, anon, authenticated;
create function public.get_handover_code_status(p_claim_id uuid)
returns table(expires_at timestamptz, next_available_at timestamptz, verified boolean, server_time timestamptz, proof_count integer)
language plpgsql security definer set search_path = '' as $$
begin
  return query select s.expires_at, s.next_available_at, s.verified, s.server_time,
    coalesce((select cardinality(k.proof_paths) from private.handover_codes k where k.claim_id = p_claim_id and k.verified_at is null), 0)
    from public.get_handover_code_status_without_proof(p_claim_id) s;
end; $$;
revoke all on function public.get_handover_code_status(uuid) from public, anon;
grant execute on function public.get_handover_code_status(uuid) to authenticated;

-- Marks both participants as confirmed and the item as returned.
create function private.finish_handover(p_claim_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare c public.post_claims%rowtype; t timestamptz := clock_timestamp();
begin
  select * into c from public.post_claims where id = p_claim_id for update;
  update public.post_claims set status = 'completed', poster_confirmed_at = coalesce(poster_confirmed_at, t),
    requester_confirmed_at = coalesce(requester_confirmed_at, t), updated_at = t where id = c.id;
  update public.post_claims set status = 'cancelled', updated_at = t where post_id = c.post_id and status = 'pending';
  update public.posts set status = 'returned' where id = c.post_id;
end; $$;
revoke all on function private.finish_handover(uuid) from public, anon, authenticated;

-- The finder verifies the owner's code; this locks the meetup photos and completes the handover.
drop function public.verify_handover_code(uuid, text, text, text[], text);
create function public.verify_handover_code(p_claim_id uuid, p_code text default null, p_token text default null, p_note text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare v_result text; v_path text; v_paths text[]; v_owner uuid; v_owner_note text; v_issued_at timestamptz;
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if private.handover_giver(p_claim_id) is distinct from auth.uid() then raise exception 'This handover is unavailable.'; end if;
  perform private.require_safe_claim(p_claim_id);
  perform private.check_action_note(p_note);
  select k.proof_paths, k.owner_note, k.created_at into v_paths, v_owner_note, v_issued_at from private.handover_codes k where k.claim_id = p_claim_id and k.verified_at is null;
  -- A code issued before meetup photos were required cannot complete the handover.
  if v_paths is null then return 'expired'; end if;
  v_result := public.verify_handover_code_without_proof(p_claim_id, p_code, p_token);
  if v_result <> 'verified' then return v_result; end if;
  foreach v_path in array v_paths loop
    if not exists (select 1 from storage.objects o where o.bucket_id = 'handover-proofs' and o.name = v_path) then raise exception 'HANDOVER_PROOF_INVALID'; end if;
  end loop;
  v_owner := private.handover_owner(p_claim_id);
  insert into private.handover_proofs(claim_id, uploader_id, image_paths) values (p_claim_id, v_owner, v_paths);
  -- The owner's note is dated when they issued the code, so it precedes the finder's note.
  if v_owner_note is not null then
    insert into public.claim_messages(claim_id, sender_id, body, action_kind, created_at)
      values (p_claim_id, v_owner, private.mask_chat_profanity(v_owner_note), 'handover_completed', v_issued_at);
  end if;
  perform private.add_action_note(p_claim_id, 'handover_verified', p_note);
  perform private.finish_handover(p_claim_id);
  return 'completed';
end; $$;
revoke all on function public.verify_handover_code(uuid, text, text, text) from public, anon;
grant execute on function public.verify_handover_code(uuid, text, text, text) to authenticated;
commit;
