begin;

-- Serialize blocking and sensitive handover actions for the same pair.
create function private.lock_user_pair(a uuid, b uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('safety:' || least(a,b)::text || ':' || greatest(a,b)::text, 0));
end; $$;
create function private.lock_block_pair() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then perform private.lock_user_pair(old.blocker_id,old.blocked_id); return old; end if;
  perform private.lock_user_pair(new.blocker_id,new.blocked_id); return new;
end; $$;
create trigger lock_block_pair before insert or delete on public.user_blocks for each row execute function private.lock_block_pair();
create function private.notify_claim_safety_change() returns trigger language plpgsql security definer set search_path = '' as $$
declare a uuid; b uuid;
begin
  if tg_op = 'DELETE' then a := old.blocker_id; b := old.blocked_id; else a := new.blocker_id; b := new.blocked_id; end if;
  if tg_op = 'INSERT' then
    delete from private.handover_codes h using public.post_claims c where h.claim_id = c.id and h.verified_at is null and c.status = 'accepted' and ((c.poster_id=a and c.requester_id=b) or (c.poster_id=b and c.requester_id=a));
  end if;
  update public.post_claims set updated_at = now() where status in ('pending','accepted') and ((poster_id=a and requester_id=b) or (poster_id=b and requester_id=a));
  if tg_op = 'DELETE' then return old; end if;
  return new;
end; $$;
create trigger notify_claim_safety_change after insert or delete on public.user_blocks for each row execute function private.notify_claim_safety_change();
create function private.require_safe_claim(p_claim_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare c public.post_claims%rowtype;
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  select * into c from public.post_claims where id = p_claim_id;
  if not found or auth.uid() not in (c.poster_id,c.requester_id) then raise exception 'Request not found.'; end if;
  perform private.lock_user_pair(c.poster_id,c.requester_id);
  if private.communication_blocked(c.poster_id,c.requester_id) then raise exception 'Communication is unavailable for this user.'; end if;
end; $$;
create function public.get_claim_safety_state(p_claim_id uuid) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare c public.post_claims%rowtype;
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  select * into c from public.post_claims where id = p_claim_id;
  if not found or auth.uid() not in (c.poster_id,c.requester_id) then raise exception 'Request not found.'; end if;
  return private.communication_blocked(c.poster_id,c.requester_id);
end; $$;

create function private.require_safe_post(p_post_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare owner_id uuid;
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  select user_id into owner_id from public.posts where id = p_post_id;
  if owner_id is null then raise exception 'This post is no longer active.'; end if;
  perform private.lock_user_pair(owner_id,auth.uid());
  if private.communication_blocked(owner_id,auth.uid()) then raise exception 'Communication is unavailable for this user.'; end if;
end; $$;
alter function public.create_post_claim(uuid,text) rename to create_post_claim_unguarded;
alter function public.send_claim_message(uuid,text) rename to send_claim_message_unguarded;
alter function public.request_claim_reopen(uuid) rename to request_claim_reopen_unguarded;
revoke all on function public.create_post_claim_unguarded(uuid,text), public.send_claim_message_unguarded(uuid,text), public.request_claim_reopen_unguarded(uuid) from public,anon,authenticated;
create function public.create_post_claim(p_post_id uuid,p_details text) returns uuid language plpgsql security definer set search_path = '' as $$
begin perform private.require_safe_post(p_post_id); return public.create_post_claim_unguarded(p_post_id,p_details); end; $$;
create or replace function public.create_post_claim_with_contact(p_post_id uuid,p_details text,p_contact text,p_messenger text) returns uuid language plpgsql security definer set search_path = '' as $$
declare result_id uuid;
begin result_id := public.create_post_claim(p_post_id,p_details); perform public.set_requester_claim_contact(result_id,p_contact,p_messenger); return result_id; end; $$;
create function public.send_claim_message(p_claim_id uuid,p_body text) returns uuid language plpgsql security definer set search_path = '' as $$
begin perform private.require_safe_claim(p_claim_id); return public.send_claim_message_unguarded(p_claim_id,p_body); end; $$;
create function public.request_claim_reopen(p_claim_id uuid) returns uuid language plpgsql security definer set search_path = '' as $$
begin perform private.require_safe_claim(p_claim_id); return public.request_claim_reopen_unguarded(p_claim_id); end; $$;

create or replace function public.transition_post_claim(p_claim_id uuid, p_action text) returns text language plpgsql security definer set search_path = '' as $$
begin
  if p_action = 'confirm' then raise exception 'Use the secure handover confirmation.'; end if;
  if p_action = 'accept' then perform private.require_safe_claim(p_claim_id); end if;
  return public.transition_post_claim_legacy(p_claim_id,p_action);
end; $$;

alter function public.generate_handover_code(uuid) rename to generate_handover_code_unguarded;
alter function public.verify_handover_code(uuid,text,text) rename to verify_handover_code_unguarded;
alter function public.complete_handover(uuid) rename to complete_handover_unguarded;
alter function public.get_handover_code_status(uuid) rename to get_handover_code_status_unguarded;
alter function public.respond_claim_reopen(uuid,boolean) rename to respond_claim_reopen_unguarded;
revoke all on function public.generate_handover_code_unguarded(uuid), public.verify_handover_code_unguarded(uuid,text,text), public.complete_handover_unguarded(uuid), public.get_handover_code_status_unguarded(uuid), public.respond_claim_reopen_unguarded(uuid,boolean) from public, anon, authenticated;
create function public.generate_handover_code(p_claim_id uuid) returns table(code text, token text, expires_at timestamptz) language plpgsql security definer set search_path = '' as $$
begin perform private.require_safe_claim(p_claim_id); return query select * from public.generate_handover_code_unguarded(p_claim_id); end; $$;
create function public.verify_handover_code(p_claim_id uuid, p_code text default null, p_token text default null) returns text language plpgsql security definer set search_path = '' as $$
begin perform private.require_safe_claim(p_claim_id); return public.verify_handover_code_unguarded(p_claim_id,p_code,p_token); end; $$;
create function public.complete_handover(p_claim_id uuid) returns text language plpgsql security definer set search_path = '' as $$
begin perform private.require_safe_claim(p_claim_id); return public.complete_handover_unguarded(p_claim_id); end; $$;
create function public.get_handover_code_status(p_claim_id uuid) returns table(expires_at timestamptz,next_available_at timestamptz,verified boolean,server_time timestamptz) language plpgsql security definer set search_path = '' as $$
begin perform private.require_safe_claim(p_claim_id); return query select * from public.get_handover_code_status_unguarded(p_claim_id); end; $$;
create function public.respond_claim_reopen(p_claim_id uuid,p_accept boolean) returns void language plpgsql security definer set search_path = '' as $$
begin if p_accept then perform private.require_safe_claim(p_claim_id); end if; perform public.respond_claim_reopen_unguarded(p_claim_id,p_accept); end; $$;

-- Limits cover direct inserts as well as RPCs. Events survive deletion of the source row.
create table private.safety_rate_events(actor_id uuid not null, kind text not null, created_at timestamptz not null default clock_timestamp());
create index safety_rate_events_actor_time on private.safety_rate_events(actor_id,kind,created_at desc);
revoke all on private.safety_rate_events from public,anon,authenticated;
create function private.enforce_safety_rate() returns trigger language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid(); k text; t timestamptz := clock_timestamp(); daily integer; hourly integer; retry_at timestamptz; hourly_retry timestamptz;
begin
  if actor is null then return new; end if;
  k := case tg_table_name when 'posts' then 'post' when 'post_claims' then 'request' when 'handover_appeals' then 'appeal' else 'report' end;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('safety-rate:' || actor::text || ':' || k,0));
  delete from private.safety_rate_events where actor_id = actor and kind = k and created_at < t - interval '24 hours';
  select count(*) into daily from private.safety_rate_events where actor_id = actor and kind = k;
  select count(*) into hourly from private.safety_rate_events where actor_id = actor and kind = k and created_at > t - interval '1 hour';
  if (k = 'post' and daily >= 5) or (k = 'request' and daily >= 30) or (k = 'report' and daily >= 10) or (k = 'appeal' and daily >= 5) then
    select min(created_at) + interval '24 hours' into retry_at from private.safety_rate_events where actor_id=actor and kind=k;
  end if;
  if k = 'request' and hourly >= 10 then
    select min(created_at) + interval '1 hour' into hourly_retry from private.safety_rate_events where actor_id=actor and kind=k and created_at > t - interval '1 hour';
    retry_at := greatest(retry_at,hourly_retry);
  end if;
  if retry_at is not null then raise exception using message = 'SAFETY_RATE_LIMIT', detail = greatest(1,ceil(extract(epoch from (retry_at-t)))::integer)::text; end if;
  if tg_table_name = 'chat_reports' then
    if exists (select 1 from public.chat_reports r where r.reporter_id = actor and ((new.content_kind = 'initial_response' and r.claim_id = new.claim_id and r.content_kind = 'initial_response') or (new.content_kind = 'message' and r.message_id = new.message_id and r.content_kind = 'message'))) then raise exception 'REPORT_ALREADY_SUBMITTED'; end if;
  end if;
  insert into private.safety_rate_events(actor_id,kind,created_at) values(actor,k,t);
  return new;
end; $$;
create trigger safety_limit_post before insert on public.posts for each row execute function private.enforce_safety_rate();
create trigger safety_limit_request before insert on public.post_claims for each row execute function private.enforce_safety_rate();
create trigger safety_limit_post_report before insert on public.post_reports for each row execute function private.enforce_safety_rate();
create trigger safety_limit_chat_report before insert on public.chat_reports for each row execute function private.enforce_safety_rate();

-- A participant may request review without revealing whether anyone blocked or reported them.
create table private.handover_appeals (
  id uuid primary key default gen_random_uuid(), claim_id uuid not null references public.post_claims(id) on delete cascade,
  requester_id uuid not null references public.profiles(id) on delete cascade,
  explanation text not null check(char_length(trim(explanation)) between 20 and 1000),
  status text not null default 'submitted' check(status in ('submitted','in_review','resolved')),
  created_at timestamptz not null default now()
);
create unique index handover_appeal_one_open on private.handover_appeals(claim_id,requester_id) where status in ('submitted','in_review');
revoke all on private.handover_appeals from public,anon,authenticated;
create trigger safety_limit_appeal before insert on private.handover_appeals for each row execute function private.enforce_safety_rate();
create function public.request_handover_review(p_claim_id uuid,p_explanation text) returns uuid language plpgsql security definer set search_path = '' as $$
declare c public.post_claims%rowtype; result uuid;
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if p_explanation is null or char_length(trim(p_explanation)) not between 20 and 1000 then raise exception 'Explain your concern in 20 to 1000 characters.'; end if;
  select * into c from public.post_claims where id = p_claim_id;
  if not found or auth.uid() not in (c.poster_id,c.requester_id) then raise exception 'Request not found.'; end if;
  insert into private.handover_appeals(claim_id,requester_id,explanation) values(c.id,auth.uid(),trim(p_explanation)) returning id into result;
  return result;
end; $$;
create function public.list_my_handover_reviews() returns table(id uuid,claim_id uuid,explanation text,status text,created_at timestamptz) language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  return query select a.id,a.claim_id,a.explanation,a.status,a.created_at from private.handover_appeals a where a.requester_id = auth.uid() order by a.created_at desc,a.id desc limit 100;
end; $$;
revoke all on function private.lock_user_pair(uuid,uuid), private.lock_block_pair(), private.notify_claim_safety_change(), private.require_safe_claim(uuid), private.require_safe_post(uuid), private.enforce_safety_rate() from public,anon,authenticated;
revoke all on function public.create_post_claim(uuid,text), public.send_claim_message(uuid,text), public.request_claim_reopen(uuid), public.get_claim_safety_state(uuid), public.generate_handover_code(uuid), public.verify_handover_code(uuid,text,text), public.complete_handover(uuid), public.get_handover_code_status(uuid), public.respond_claim_reopen(uuid,boolean), public.request_handover_review(uuid,text), public.list_my_handover_reviews() from public,anon,authenticated;
grant execute on function public.create_post_claim(uuid,text), public.send_claim_message(uuid,text), public.request_claim_reopen(uuid), public.get_claim_safety_state(uuid), public.generate_handover_code(uuid), public.verify_handover_code(uuid,text,text), public.complete_handover(uuid), public.get_handover_code_status(uuid), public.respond_claim_reopen(uuid,boolean), public.request_handover_review(uuid,text), public.list_my_handover_reviews() to authenticated;
commit;
