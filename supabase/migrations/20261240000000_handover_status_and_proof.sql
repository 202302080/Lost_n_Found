begin;

-- 1. Feed handover status -----------------------------------------------------
-- One row per post while it has an accepted request, so the feed can embed and
-- filter by handover state. It reveals only what post details already shows
-- verified users (whether a handover is in progress), never who is involved.
create table public.post_handovers (
  post_id uuid primary key references public.posts(id) on delete cascade,
  started_at timestamptz not null default now()
);
alter table public.post_handovers enable row level security;
revoke all on public.post_handovers from public, anon, authenticated;
grant select (post_id, started_at) on public.post_handovers to authenticated;
-- The posts subquery applies the caller's own post visibility rules.
create policy post_handovers_read on public.post_handovers for select to authenticated
  using (coalesce(private.is_verified_cvsu_user(), false) and not coalesce(private.is_account_suspended(), false)
    and exists (select 1 from public.posts p where p.id = post_id));
create policy require_mfa on public.post_handovers as restrictive to authenticated
  using ((select private.mfa_session_allowed())) with check ((select private.mfa_session_allowed()));

create function private.sync_post_handover() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.status = 'accepted' and new.status <> 'accepted' then
    delete from public.post_handovers where post_id = old.post_id;
  end if;
  if new.status = 'accepted' and (tg_op = 'INSERT' or old.status is distinct from 'accepted') then
    insert into public.post_handovers(post_id) values (new.post_id) on conflict (post_id) do nothing;
  end if;
  return null;
end; $$;
revoke all on function private.sync_post_handover() from public, anon, authenticated;
create trigger sync_post_handover after insert or update of status on public.post_claims
  for each row execute function private.sync_post_handover();
insert into public.post_handovers(post_id, started_at)
  select c.post_id, c.updated_at from public.post_claims c where c.status = 'accepted'
  on conflict (post_id) do nothing;

-- 2. Handover proof photos ----------------------------------------------------
-- The giver uploads 1-3 photos to <uid>/<claim_id>/<random> in a private
-- bucket, then submits their paths with the handover code. The paths are
-- recorded in the same transaction as a successful verification; recorded
-- objects can no longer be deleted by clients, and no client may overwrite one.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('handover-proofs', 'handover-proofs', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
do $$
begin
  if exists (
    select 1 from storage.buckets
    where id = 'handover-proofs' and (
      public is distinct from false
      or name is distinct from id
      or file_size_limit is distinct from 10485760
      or allowed_mime_types is distinct from array['image/jpeg', 'image/png', 'image/webp']::text[]
    )
  ) then
    raise exception 'The existing handover-proofs bucket does not match the required private settings. Review it in Storage before rerunning.';
  end if;
end;
$$;

create table private.handover_proofs (
  id uuid primary key default gen_random_uuid(),
  claim_id uuid not null references public.post_claims(id) on delete cascade,
  uploader_id uuid not null references public.profiles(id) on delete cascade,
  image_paths text[] not null check (cardinality(image_paths) between 1 and 3),
  verified_at timestamptz not null default now()
);
create index handover_proofs_claim_idx on private.handover_proofs(claim_id, verified_at desc);
create index handover_proofs_paths_idx on private.handover_proofs using gin (image_paths);
revoke all on private.handover_proofs from public, anon, authenticated;

-- Evidence is append-only; only deletion of the request or account removes it.
create function private.prevent_handover_proof_update() returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'Handover proof cannot be changed.'; end; $$;
create trigger handover_proofs_immutable before update on private.handover_proofs
  for each row execute function private.prevent_handover_proof_update();

-- The giver: the finder hands the item over. On a lost post that is the
-- requester; on a found post it is the poster.
create function private.handover_giver(p_claim_id uuid) returns uuid language sql stable security definer set search_path = '' as $$
  select case when p.type = 'lost' then c.requester_id else c.poster_id end
  from public.post_claims c join public.posts p on p.id = c.post_id
  where c.id = p_claim_id;
$$;
revoke all on function private.handover_giver(uuid) from public, anon, authenticated;

create function private.can_upload_handover_proof(p_name text) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.is_verified_cvsu_user(), false)
    and not coalesce(private.is_account_limited(), false)
    and (storage.foldername(p_name))[1] = (select auth.uid())::text
    and exists (
      select 1 from public.post_claims c join public.posts p on p.id = c.post_id
      where c.id::text = (storage.foldername(p_name))[2]
        and c.status = 'accepted' and p.status = 'active'
        and (select auth.uid()) = case when p.type = 'lost' then c.requester_id else c.poster_id end
    );
$$;
create function private.can_read_handover_proof(p_name text) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.is_verified_cvsu_user(), false)
    and not coalesce(private.is_account_suspended(), false)
    and (
      (storage.foldername(p_name))[1] = (select auth.uid())::text
      or coalesce(private.is_admin(), false)
      or exists (
        select 1 from private.handover_proofs h join public.post_claims c on c.id = h.claim_id
        where h.image_paths @> array[p_name] and (select auth.uid()) in (c.poster_id, c.requester_id)
      )
    );
$$;
create function private.can_delete_handover_proof(p_name text) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.is_verified_cvsu_user(), false)
    and (storage.foldername(p_name))[1] = (select auth.uid())::text
    and not exists (select 1 from private.handover_proofs h where h.image_paths @> array[p_name]);
$$;
revoke all on function private.can_upload_handover_proof(text), private.can_read_handover_proof(text), private.can_delete_handover_proof(text) from public, anon, authenticated;
grant execute on function private.can_upload_handover_proof(text), private.can_read_handover_proof(text), private.can_delete_handover_proof(text) to authenticated;

create policy handover_proofs_read on storage.objects for select to authenticated
  using (bucket_id = 'handover-proofs' and (select private.can_read_handover_proof(name)));
create policy handover_proofs_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'handover-proofs' and (select private.can_upload_handover_proof(name)));
-- Unused uploads (for example after a wrong code) may be removed by their uploader.
create policy handover_proofs_delete_unused on storage.objects for delete to authenticated
  using (bucket_id = 'handover-proofs' and (select private.can_delete_handover_proof(name)));

drop policy foundit_require_mfa on storage.objects;
create policy foundit_require_mfa on storage.objects as restrictive to authenticated
  using (bucket_id not in ('avatars', 'post-images', 'handover-proofs') or (select private.mfa_session_allowed()))
  with check (bucket_id not in ('avatars', 'post-images', 'handover-proofs') or (select private.mfa_session_allowed()));

-- Verification now requires proof. The previous entry point stays callable only
-- from this wrapper, so older clients cannot verify without proof.
alter function public.verify_handover_code(uuid, text, text) rename to verify_handover_code_without_proof;
revoke all on function public.verify_handover_code_without_proof(uuid, text, text) from public, anon, authenticated;

create function public.verify_handover_code(p_claim_id uuid, p_code text default null, p_token text default null, p_proof_paths text[] default null)
returns text language plpgsql security definer set search_path = '' as $$
declare v_result text; v_path text; v_prefix text;
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if private.handover_giver(p_claim_id) is distinct from auth.uid() then raise exception 'This handover is unavailable.'; end if;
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
  end if;
  return v_result;
end; $$;
revoke all on function public.verify_handover_code(uuid, text, text, text[]) from public, anon;
grant execute on function public.verify_handover_code(uuid, text, text, text[]) to authenticated;

-- Participants and administrators can list a request's verified proof.
create function public.get_handover_proofs(p_claim_id uuid)
returns table (id uuid, uploader_id uuid, image_paths text[], verified_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(private.is_verified_cvsu_user(), false) or coalesce(private.is_account_suspended(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if not coalesce(private.is_admin(), false) and not exists (
    select 1 from public.post_claims c where c.id = p_claim_id and auth.uid() in (c.poster_id, c.requester_id)
  ) then raise exception 'Request not found.'; end if;
  return query select h.id, h.uploader_id, h.image_paths, h.verified_at
    from private.handover_proofs h where h.claim_id = p_claim_id order by h.verified_at desc;
end; $$;
revoke all on function public.get_handover_proofs(uuid) from public, anon;
grant execute on function public.get_handover_proofs(uuid) to authenticated;

commit;
