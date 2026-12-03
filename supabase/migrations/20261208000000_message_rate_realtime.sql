begin;

-- Keep rate-limit history independently of requests, which participants can delete.
create table private.claim_message_rate_events (
  sender_id uuid not null,
  claim_id uuid not null,
  sent_at timestamptz not null
);
revoke all on private.claim_message_rate_events from public, anon, authenticated;
create index claim_message_rate_events_sender_time_idx on private.claim_message_rate_events (sender_id, sent_at desc);
insert into private.claim_message_rate_events (sender_id, claim_id, sent_at)
select sender_id, claim_id, created_at from public.claim_messages where created_at > now() - interval '24 hours';

create or replace function public.send_claim_message(p_claim_id uuid, p_body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  c public.post_claims%rowtype; result_id uuid; sender uuid := auth.uid();
  current_time_at_send timestamptz; retry_at timestamptz; next_retry timestamptz;
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if p_body is null or char_length(trim(p_body)) not between 1 and 1000 then raise exception 'Enter a message of up to 1000 characters.'; end if;
  -- Serialize every send by this account, including sends to different requests.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(sender::text, 894273));
  select * into c from public.post_claims where id = p_claim_id for update;
  if not found or sender not in (c.poster_id, c.requester_id) then raise exception 'Request not found.'; end if;
  if c.status not in ('pending', 'accepted') then raise exception 'This request is closed.'; end if;
  if private.communication_blocked(c.poster_id, c.requester_id) then raise exception 'Communication is unavailable for this user.'; end if;
  current_time_at_send := pg_catalog.clock_timestamp();
  delete from private.claim_message_rate_events where sender_id = sender and sent_at <= current_time_at_send - interval '24 hours';
  select max(sent_at) + interval '5 seconds' into retry_at
    from private.claim_message_rate_events where sender_id = sender and sent_at > current_time_at_send - interval '5 seconds';
  select sent_at + interval '1 hour' into next_retry from private.claim_message_rate_events
    where sender_id = sender and claim_id = p_claim_id and sent_at > current_time_at_send - interval '1 hour'
    order by sent_at desc offset 19 limit 1;
  retry_at := greatest(retry_at, next_retry);
  select sent_at + interval '24 hours' into next_retry from private.claim_message_rate_events
    where sender_id = sender and sent_at > current_time_at_send - interval '24 hours'
    order by sent_at desc offset 59 limit 1;
  retry_at := greatest(retry_at, next_retry);
  if retry_at is not null then
    raise exception using message = 'MESSAGE_RATE_LIMIT', detail = greatest(1, ceil(extract(epoch from (retry_at - current_time_at_send)))::integer)::text;
  end if;
  insert into public.claim_messages (claim_id, sender_id, body) values (c.id, sender, private.mask_chat_profanity(trim(p_body))) returning id into result_id;
  insert into private.claim_message_rate_events (sender_id, claim_id, sent_at) values (sender, c.id, current_time_at_send);
  return result_id;
end; $$;

-- Realtime still applies the existing participant-only row security policy.
do $$ begin
  if exists (select 1 from pg_catalog.pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_catalog.pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'claim_messages') then
    alter publication supabase_realtime add table public.claim_messages;
  end if;
end $$;
commit;
