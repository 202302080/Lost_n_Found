begin;

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  claim_id uuid references public.post_claims(id) on delete set null,
  kind text not null check (kind in ('request_created','request_accepted','request_declined','request_cancelled','handover_confirmed','handover_completed','message_received')),
  read_at timestamptz,
  created_at timestamptz not null default now(),
  push_status text not null default 'pending' check (push_status in ('pending','processing','sent','failed'))
);
create index notifications_recipient_created_idx on public.notifications(recipient_id, created_at desc, id desc);
create index notifications_unread_idx on public.notifications(recipient_id) where read_at is null;
alter table public.notifications enable row level security;
revoke all on public.notifications from public, anon, authenticated;
grant select (id, recipient_id, claim_id, kind, read_at, created_at) on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
create policy notifications_read_own on public.notifications for select to authenticated
  using (coalesce(private.is_verified_cvsu_user(), false) and recipient_id = auth.uid());
create policy notifications_update_own on public.notifications for update to authenticated
  using (coalesce(private.is_verified_cvsu_user(), false) and recipient_id = auth.uid())
  with check (coalesce(private.is_verified_cvsu_user(), false) and recipient_id = auth.uid());

create table public.push_devices (
  token text primary key check (length(token) between 20 and 256),
  user_id uuid not null references public.profiles(id) on delete cascade,
  updated_at timestamptz not null default now()
);
create index push_devices_user_idx on public.push_devices(user_id);
alter table public.push_devices enable row level security;
revoke all on public.push_devices from public, anon, authenticated;

create function public.register_push_device(p_token text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if p_token is null or length(p_token) not between 20 and 256 or p_token !~ '^(Expo|Exponent)PushToken\[[A-Za-z0-9_-]+\]$' then raise exception 'Invalid push token.'; end if;
  insert into public.push_devices(token, user_id) values (p_token, auth.uid())
    on conflict (token) do update set user_id = excluded.user_id, updated_at = now();
end; $$;
create function public.unregister_push_device(p_token text)
returns void language sql security definer set search_path = '' as $$
  delete from public.push_devices where token = p_token and user_id = auth.uid();
$$;
revoke all on function public.register_push_device(text), public.unregister_push_device(text) from public, anon, authenticated;
grant execute on function public.register_push_device(text), public.unregister_push_device(text) to authenticated;

create function private.notify_claim_activity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare target uuid; event_kind text; actor uuid := auth.uid();
begin
  if tg_op = 'INSERT' then target := new.poster_id; event_kind := 'request_created';
  elsif new.status is distinct from old.status then
    target := case when actor = new.requester_id then new.poster_id else new.requester_id end;
    event_kind := case new.status when 'accepted' then 'request_accepted' when 'rejected' then 'request_declined' when 'cancelled' then 'request_cancelled' when 'completed' then 'handover_completed' else null end;
  elsif (new.poster_confirmed_at is distinct from old.poster_confirmed_at) or (new.requester_confirmed_at is distinct from old.requester_confirmed_at) then
    target := case when actor = new.poster_id then new.requester_id else new.poster_id end; event_kind := 'handover_confirmed';
  end if;
  if target is not null and event_kind is not null and target is distinct from actor then
    insert into public.notifications(recipient_id, claim_id, kind) values (target, new.id, event_kind);
  end if;
  return new;
end; $$;
create trigger notify_claim_activity after insert or update on public.post_claims for each row execute function private.notify_claim_activity();

create function private.notify_claim_message()
returns trigger language plpgsql security definer set search_path = '' as $$
declare c public.post_claims%rowtype; target uuid;
begin
  select * into c from public.post_claims where id = new.claim_id;
  if not found then return new; end if;
  target := case when new.sender_id = c.poster_id then c.requester_id else c.poster_id end;
  if target is not null and target <> new.sender_id then insert into public.notifications(recipient_id, claim_id, kind) values (target, c.id, 'message_received'); end if;
  return new;
end; $$;
create trigger notify_claim_message after insert on public.claim_messages for each row execute function private.notify_claim_message();
revoke all on function private.notify_claim_activity(), private.notify_claim_message() from public, anon, authenticated;
commit;
