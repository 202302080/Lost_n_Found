-- DESTRUCTIVE: permanently deletes all Found IT! posts and profiles.
-- Disable the Before User Created Auth hook before running this script.
-- This script does not delete Auth users, Storage buckets, or stored files.
-- See supabase/README.md before using it, especially if rebuilding the schema.
-- Do not run this automatically or as a migration.

begin;

-- Remove the Auth trigger before removing the profile table it writes to.
drop trigger if exists on_auth_user_created on auth.users;

-- These policies live on a shared Supabase table and must be removed explicitly.
drop policy if exists images_read on storage.objects;
drop policy if exists images_insert_own on storage.objects;
drop policy if exists images_update_own on storage.objects;
drop policy if exists images_delete_own on storage.objects;

-- The post table must be removed first because it references profiles.
-- No CASCADE: unexpected dependencies cause the transaction to fail safely.
drop trigger if exists notify_claim_activity on public.post_claims;
drop trigger if exists notify_claim_message on public.claim_messages;
drop function if exists private.notify_claim_activity();
drop function if exists private.notify_claim_message();
drop function if exists public.register_push_device(text);
drop function if exists public.unregister_push_device(text);
drop function if exists public.get_my_sessions();
drop table if exists public.notifications;
drop table if exists public.push_devices;
drop function if exists public.get_post_request_state(uuid);
drop function if exists public.request_claim_reopen(uuid);
drop function if exists public.respond_claim_reopen(uuid,boolean);
drop table if exists public.claim_reopen_requests;
drop table if exists private.claim_message_rate_events;
drop function if exists public.create_post_claim(uuid,text);
drop function if exists public.send_claim_message(uuid,text);
drop function if exists public.report_claim_content(uuid,uuid,text);
drop table if exists public.chat_reports;
drop function if exists private.communication_blocked(uuid,uuid);
drop function if exists private.mask_chat_profanity(text);
drop table if exists public.user_blocks;
drop function if exists public.get_own_post_contact(uuid);
drop table if exists public.claim_messages;
drop function if exists public.transition_post_claim(uuid,text);
drop function if exists public.reopen_returned_post(uuid);
drop table if exists public.post_claims;
drop table if exists public.post_reports;
drop table if exists public.posts;
drop table if exists public.profiles;

drop function if exists private.sync_post_images();
drop function if exists private.valid_post_images(text[], uuid);
drop function if exists private.create_profile();
drop function if exists private.touch_updated_at();
drop function if exists private.is_cvsu_campus_location(double precision,double precision);
drop function if exists private.is_verified_cvsu_user();
drop function if exists public.hook_restrict_signup_to_cvsu(jsonb);

commit;
