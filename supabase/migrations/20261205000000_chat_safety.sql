begin;

-- Only the blocking user can see or remove their own blocks.
create table public.user_blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
alter table public.user_blocks enable row level security;
revoke all on public.user_blocks from public, anon, authenticated;
grant select, insert, delete on public.user_blocks to authenticated;
create policy user_blocks_read_own on public.user_blocks for select to authenticated
  using (coalesce(private.is_verified_cvsu_user(), false) and blocker_id = auth.uid());
create policy user_blocks_create_own on public.user_blocks for insert to authenticated
  with check (coalesce(private.is_verified_cvsu_user(), false) and blocker_id = auth.uid() and blocked_id <> auth.uid());
create policy user_blocks_delete_own on public.user_blocks for delete to authenticated
  using (coalesce(private.is_verified_cvsu_user(), false) and blocker_id = auth.uid());

create function private.communication_blocked(first_id uuid, second_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.user_blocks b where (b.blocker_id = first_id and b.blocked_id = second_id) or (b.blocker_id = second_id and b.blocked_id = first_id));
$$;
revoke all on function private.communication_blocked(uuid,uuid) from public, anon, authenticated;

-- A conservative, case-insensitive word list. Match whole words to reduce false positives.
-- It is not a comprehensive harassment detector and does not rewrite historical content.
create function private.mask_chat_profanity(content text)
returns text language plpgsql immutable set search_path = '' as $$
declare result text := content; matched text[]; match_at integer;
begin
  loop
    matched := pg_catalog.regexp_match(result, '\m(f[u*]ck(s|ed|ing|er)?|sh[i1]t(s|ty)?|b[i1]tch(es)?|asshole(s)?|putang[[:space:]]*ina|puking[[:space:]]*ina|tangina|gago|gaga|ulol|tarantado|tarantada|pisti|tite|titi|burat|kantot|pakyu)\M', 'i');
    exit when matched is null;
    match_at := pg_catalog.strpos(result, matched[1]);
    result := pg_catalog.substr(result, 1, match_at - 1) || pg_catalog.repeat('*', pg_catalog.char_length(matched[1])) || pg_catalog.substr(result, match_at + pg_catalog.char_length(matched[1]));
  end loop;
  return result;
end; $$;
revoke all on function private.mask_chat_profanity(text) from public, anon, authenticated;

create or replace function public.create_post_claim(p_post_id uuid, p_details text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare p public.posts%rowtype; result_id uuid;
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if p_details is null or char_length(trim(p_details)) not between 10 and 1000 then raise exception 'Enter between 10 and 1000 characters.'; end if;
  select * into p from public.posts where id = p_post_id for update;
  if not found or p.status <> 'active' then raise exception 'This post is no longer active.'; end if;
  if p.user_id = auth.uid() then raise exception 'You cannot respond to your own post.'; end if;
  if private.communication_blocked(p.user_id, auth.uid()) then raise exception 'Communication is unavailable for this user.'; end if;
  if exists (select 1 from public.post_claims where post_id = p.id and status = 'accepted') then raise exception 'A handover is already in progress.'; end if;
  insert into public.post_claims (post_id, poster_id, requester_id, details)
    values (p.id, p.user_id, auth.uid(), private.mask_chat_profanity(trim(p_details))) returning id into result_id;
  return result_id;
end; $$;

create or replace function public.send_claim_message(p_claim_id uuid, p_body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c public.post_claims%rowtype; result_id uuid;
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if p_body is null or char_length(trim(p_body)) not between 1 and 1000 then raise exception 'Enter a message of up to 1000 characters.'; end if;
  select * into c from public.post_claims where id = p_claim_id for update;
  if not found or auth.uid() not in (c.poster_id, c.requester_id) then raise exception 'Request not found.'; end if;
  if c.status not in ('pending', 'accepted') then raise exception 'This request is closed.'; end if;
  if private.communication_blocked(c.poster_id, c.requester_id) then raise exception 'Communication is unavailable for this user.'; end if;
  insert into public.claim_messages (claim_id, sender_id, body) values (c.id, auth.uid(), private.mask_chat_profanity(trim(p_body))) returning id into result_id;
  return result_id;
end; $$;

-- Reports contain only the selected message or initial response and the reporter's reason.
create table public.chat_reports (
  id uuid primary key default gen_random_uuid(),
  claim_id uuid not null references public.post_claims(id) on delete cascade,
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  reported_user_id uuid not null references public.profiles(id) on delete cascade,
  message_id uuid references public.claim_messages(id) on delete set null,
  content_kind text not null check (content_kind in ('message', 'initial_response')),
  content_snapshot text not null,
  reason text not null check (char_length(trim(reason)) between 5 and 1000),
  created_at timestamptz not null default now()
);
alter table public.chat_reports enable row level security;
revoke all on public.chat_reports from public, anon, authenticated;

create function public.report_claim_content(p_claim_id uuid, p_message_id uuid, p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c public.post_claims%rowtype; m public.claim_messages%rowtype; target_user uuid; selected_content text; kind text; result_id uuid;
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if p_reason is null or char_length(trim(p_reason)) not between 5 and 1000 then raise exception 'Enter a reason between 5 and 1000 characters.'; end if;
  select * into c from public.post_claims where id = p_claim_id;
  if not found or auth.uid() not in (c.poster_id, c.requester_id) then raise exception 'Request not found.'; end if;
  if p_message_id is null then
    target_user := c.requester_id; selected_content := c.details; kind := 'initial_response';
  else
    select * into m from public.claim_messages where id = p_message_id and claim_id = c.id;
    if not found then raise exception 'Message not found.'; end if;
    target_user := m.sender_id; selected_content := m.body; kind := 'message';
  end if;
  if target_user = auth.uid() then raise exception 'You cannot report your own content.'; end if;
  insert into public.chat_reports (claim_id, reporter_id, reported_user_id, message_id, content_kind, content_snapshot, reason)
    values (c.id, auth.uid(), target_user, p_message_id, kind, selected_content, trim(p_reason)) returning id into result_id;
  return result_id;
end; $$;
revoke all on function public.report_claim_content(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.report_claim_content(uuid,uuid,text) to authenticated;
commit;
