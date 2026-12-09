begin;
-- Optional note left with a request action (accept, decline, cancel, handover
-- verification, receipt). It is stored as a labelled conversation message in
-- the same transaction as the action, so a failed action leaves no note and a
-- rejected note undoes the action.
alter table public.claim_messages add column action_kind text
  check (action_kind in ('accepted', 'declined', 'cancelled', 'handover_verified', 'handover_completed'));

-- Notes bypass the accepted-only and per-message rate rules because each one
-- is tied to a single state change, which the request rules already limit.
-- Blocks, account limits, length and the word filter still apply.
create function private.add_action_note(p_claim_id uuid, p_kind text, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.post_claims%rowtype; sender uuid := auth.uid();
begin
  if p_note is null or trim(p_note) = '' then return; end if;
  if char_length(trim(p_note)) > 500 then raise exception 'ACTION_NOTE_TOO_LONG'; end if;
  if coalesce(private.is_account_limited(), false) then raise exception 'ACTION_NOTE_RESTRICTED'; end if;
  select * into c from public.post_claims where id = p_claim_id;
  if not found or sender is null or sender not in (c.poster_id, c.requester_id) then raise exception 'Request not found.'; end if;
  if private.communication_blocked(c.poster_id, c.requester_id) then raise exception 'ACTION_NOTE_BLOCKED'; end if;
  insert into public.claim_messages(claim_id, sender_id, body, action_kind)
    values (c.id, sender, private.mask_chat_profanity(trim(p_note)), p_kind);
end; $$;
revoke all on function private.add_action_note(uuid, text, text) from public, anon, authenticated;

create function private.check_action_note(p_note text) returns void language plpgsql immutable set search_path = '' as $$
begin
  if p_note is not null and char_length(trim(p_note)) > 500 then raise exception 'ACTION_NOTE_TOO_LONG'; end if;
end; $$;
revoke all on function private.check_action_note(text) from public, anon, authenticated;

create function public.transition_post_claim_with_note(p_claim_id uuid, p_action text, p_note text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare v_kind text; v_result text;
begin
  v_kind := case p_action when 'accept' then 'accepted' when 'reject' then 'declined' when 'cancel' then 'cancelled' end;
  if v_kind is null then raise exception 'This action is not available for this request.'; end if;
  perform private.check_action_note(p_note);
  v_result := public.transition_post_claim(p_claim_id, p_action);
  perform private.add_action_note(p_claim_id, v_kind, p_note);
  return v_result;
end; $$;
revoke all on function public.transition_post_claim_with_note(uuid, text, text) from public, anon;
grant execute on function public.transition_post_claim_with_note(uuid, text, text) to authenticated;

create function public.complete_handover_with_note(p_claim_id uuid, p_note text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare v_result text;
begin
  perform private.check_action_note(p_note);
  v_result := public.complete_handover(p_claim_id);
  perform private.add_action_note(p_claim_id, 'handover_completed', p_note);
  return v_result;
end; $$;
revoke all on function public.complete_handover_with_note(uuid, text) from public, anon;
grant execute on function public.complete_handover_with_note(uuid, text) to authenticated;

-- Code verification gains the same optional note, recorded only when verified.
drop function public.verify_handover_code(uuid, text, text, text[]);
create function public.verify_handover_code(p_claim_id uuid, p_code text default null, p_token text default null, p_proof_paths text[] default null, p_note text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare v_result text; v_path text; v_prefix text;
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if private.handover_giver(p_claim_id) is distinct from auth.uid() then raise exception 'This handover is unavailable.'; end if;
  perform private.check_action_note(p_note);
  if p_proof_paths is null or cardinality(p_proof_paths) = 0 then raise exception 'HANDOVER_PROOF_REQUIRED'; end if;
  if cardinality(p_proof_paths) > 3 or (select count(distinct x) from unnest(p_proof_paths) x) <> cardinality(p_proof_paths) then raise exception 'HANDOVER_PROOF_INVALID'; end if;
  v_prefix := auth.uid()::text || '/' || p_claim_id::text || '/';
  foreach v_path in array p_proof_paths loop
    if v_path is null or left(v_path, length(v_prefix)) <> v_prefix
      or not exists (select 1 from storage.objects o where o.bucket_id = 'handover-proofs' and o.name = v_path)
      or exists (select 1 from private.handover_proofs h where h.image_paths @> array[v_path]) then
      raise exception 'HANDOVER_PROOF_INVALID';
    end if;
  end loop;
  v_result := public.verify_handover_code_without_proof(p_claim_id, p_code, p_token);
  if v_result = 'verified' then
    insert into private.handover_proofs(claim_id, uploader_id, image_paths) values (p_claim_id, auth.uid(), p_proof_paths);
    perform private.add_action_note(p_claim_id, 'handover_verified', p_note);
  end if;
  return v_result;
end; $$;
revoke all on function public.verify_handover_code(uuid, text, text, text[], text) from public, anon;
grant execute on function public.verify_handover_code(uuid, text, text, text[], text) to authenticated;
commit;
