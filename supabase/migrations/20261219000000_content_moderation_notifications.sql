begin;

-- Inform the owner when an administrator hides or restores their content.
-- The notification is deliberately generic: the internal moderation reason
-- stays in the administrator audit log instead of being shown to the owner.
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'request_created', 'request_accepted', 'request_declined', 'request_cancelled',
  'handover_confirmed', 'handover_completed', 'message_received',
  'reopen_requested', 'reopen_accepted', 'reopen_declined',
  'report_reply', 'report_status_changed', 'moderation_case_created',
  'content_hidden', 'content_restored'
));

create function private.notify_post_moderation_event()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.hidden_at is not null and old.hidden_at is null then
    insert into public.notifications (recipient_id, kind) values (new.user_id, 'content_hidden');
  elsif new.hidden_at is null and old.hidden_at is not null then
    insert into public.notifications (recipient_id, kind) values (new.user_id, 'content_restored');
  end if;
  return new;
end; $$;
revoke all on function private.notify_post_moderation_event() from public, anon, authenticated;
create trigger notify_post_moderation_event after update of hidden_at on public.posts
  for each row execute function private.notify_post_moderation_event();

create function private.notify_claim_message_moderation_event()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.hidden_at is not null and old.hidden_at is null then
    insert into public.notifications (recipient_id, claim_id, kind) values (new.sender_id, new.claim_id, 'content_hidden');
  elsif new.hidden_at is null and old.hidden_at is not null then
    insert into public.notifications (recipient_id, claim_id, kind) values (new.sender_id, new.claim_id, 'content_restored');
  end if;
  return new;
end; $$;
revoke all on function private.notify_claim_message_moderation_event() from public, anon, authenticated;
create trigger notify_claim_message_moderation_event after update of hidden_at on public.claim_messages
  for each row execute function private.notify_claim_message_moderation_event();

create function private.notify_claim_details_moderation_event()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.details_hidden_at is not null and old.details_hidden_at is null then
    insert into public.notifications (recipient_id, claim_id, kind) values (new.requester_id, new.id, 'content_hidden');
  elsif new.details_hidden_at is null and old.details_hidden_at is not null then
    insert into public.notifications (recipient_id, claim_id, kind) values (new.requester_id, new.id, 'content_restored');
  end if;
  return new;
end; $$;
revoke all on function private.notify_claim_details_moderation_event() from public, anon, authenticated;
create trigger notify_claim_details_moderation_event after update of details_hidden_at on public.post_claims
  for each row execute function private.notify_claim_details_moderation_event();

commit;
