-- DESTRUCTIVE: permanently deletes all Found IT! posts and profiles.
-- Disable the Before User Created Auth hook before running this script.
-- This script does not delete Auth users, Storage buckets, or stored files.
-- See supabase/README.md before using it, especially if rebuilding the schema.
-- Do not run this automatically or as a migration.

begin;

do $$ begin
  if to_regclass('public.posts') is not null then execute 'drop trigger if exists set_post_location on public.posts'; end if;
end $$;
drop function if exists private.set_post_location();
drop function if exists public.describe_campus_location(double precision,double precision);
drop function if exists private.campus_location_label(double precision,double precision);
drop function if exists private.campus_xy(double precision,double precision);
drop table if exists private.campus_places;
drop function if exists public.list_my_conversations(integer,integer);
drop function if exists public.get_admin_cache_revision();
drop function if exists public.get_list_cache_revision();
do $$ begin
  if to_regclass('private.moderation_cases') is not null then execute 'drop trigger if exists cache_revision_cases on private.moderation_cases'; end if;
  if to_regclass('private.admin_audit_log') is not null then execute 'drop trigger if exists cache_revision_audit on private.admin_audit_log'; end if;
  if to_regclass('private.admin_users') is not null then execute 'drop trigger if exists cache_revision_admins on private.admin_users'; end if;
  if to_regclass('public.post_reports') is not null then execute 'drop trigger if exists cache_revision_post_reports on public.post_reports'; end if;
  if to_regclass('public.chat_reports') is not null then execute 'drop trigger if exists cache_revision_chat_reports on public.chat_reports'; end if;
  if to_regclass('private.handover_appeals') is not null then execute 'drop trigger if exists cache_revision_appeals on private.handover_appeals'; end if;
  if to_regclass('public.posts') is not null then execute 'drop trigger if exists cache_revision_posts on public.posts'; end if;
  if to_regclass('public.post_claims') is not null then execute 'drop trigger if exists cache_revision_claims on public.post_claims'; end if;
  if to_regclass('public.profiles') is not null then execute 'drop trigger if exists cache_revision_profiles on public.profiles'; end if;
  if to_regclass('private.account_restrictions') is not null then execute 'drop trigger if exists cache_revision_restrictions on private.account_restrictions'; end if;
end $$;
drop function if exists private.bump_list_cache_revision();
drop table if exists private.list_cache_revision;

-- Remove the Auth trigger before removing the profile table it writes to.
drop trigger if exists on_auth_user_created on auth.users;

-- These policies live on a shared Supabase table and must be removed explicitly.
drop policy if exists foundit_require_mfa on storage.objects;
drop policy if exists images_read on storage.objects;
drop policy if exists images_insert_own on storage.objects;
drop policy if exists images_update_own on storage.objects;
drop policy if exists images_delete_own on storage.objects;
drop policy if exists handover_proofs_read on storage.objects;
drop policy if exists handover_proofs_insert on storage.objects;
drop policy if exists handover_proofs_delete_unused on storage.objects;
-- Handover proof records are deleted; files in the handover-proofs bucket are preserved.
drop function if exists public.get_handover_proofs(uuid);
drop function if exists public.transition_post_claim_with_note(uuid,text,text);
drop function if exists public.complete_handover_with_note(uuid,text);
drop function if exists private.add_action_note(uuid,text,text);
drop function if exists private.check_action_note(text);
drop function if exists public.verify_handover_code(uuid,text,text,text);
drop function if exists public.generate_handover_code(uuid,text[],text);
drop function if exists public.generate_handover_code_without_proof(uuid);
drop function if exists public.get_handover_code_status_without_proof(uuid);
drop function if exists private.finish_handover(uuid);
drop function if exists private.handover_owner(uuid);
drop function if exists public.verify_handover_code(uuid,text,text,text[],text);
drop function if exists public.verify_handover_code(uuid,text,text,text[]);
drop function if exists public.verify_handover_code_without_proof(uuid,text,text);
drop function if exists private.can_upload_handover_proof(text);
drop function if exists private.can_read_handover_proof(text);
drop function if exists private.can_delete_handover_proof(text);
drop function if exists private.handover_giver(uuid);
drop table if exists private.handover_proofs;
drop function if exists private.prevent_handover_proof_update();
do $$ begin
  if to_regclass('public.post_claims') is not null then execute 'drop trigger if exists sync_post_handover on public.post_claims'; end if;
end $$;
drop table if exists public.post_handovers;
drop function if exists private.sync_post_handover();

-- Remove the policies that reference the admin helpers before removing them.
do $$ begin
  if to_regclass('public.posts') is not null then
    execute 'drop policy if exists posts_read on public.posts';
    execute 'drop policy if exists posts_create_own on public.posts';
    execute 'drop policy if exists posts_update_own on public.posts';
    execute 'drop policy if exists posts_delete_own on public.posts';
  end if;
  if to_regclass('public.profiles') is not null then
    execute 'drop policy if exists profiles_read on public.profiles';
    execute 'drop policy if exists profiles_update_own on public.profiles';
  end if;
  if to_regclass('public.post_claims') is not null then execute 'drop policy if exists claims_read_participants on public.post_claims'; end if;
  if to_regclass('public.claim_messages') is not null then execute 'drop policy if exists claim_messages_read_participants on public.claim_messages'; end if;
  if to_regclass('public.notifications') is not null then
    execute 'drop policy if exists notifications_read_own on public.notifications';
    execute 'drop policy if exists notifications_update_own on public.notifications';
  end if;
  if to_regclass('public.post_reports') is not null then execute 'drop policy if exists reports_create on public.post_reports'; end if;
end $$;

-- Remove moderation triggers before the functions they call.
do $$ begin
  if to_regclass('public.post_reports') is not null then execute 'drop trigger if exists create_case_for_post_report on public.post_reports'; end if;
  if to_regclass('public.chat_reports') is not null then
    execute 'drop trigger if exists create_case_for_chat_report on public.chat_reports';
    execute 'drop trigger if exists sync_case_from_chat_report on public.chat_reports';
  end if;
  if to_regclass('private.handover_appeals') is not null then
    execute 'drop trigger if exists create_case_for_handover_appeal on private.handover_appeals';
    execute 'drop trigger if exists sync_case_from_handover_appeal on private.handover_appeals';
  end if;
  if to_regclass('private.chat_report_replies') is not null then execute 'drop trigger if exists sync_legacy_chat_report_reply on private.chat_report_replies'; end if;
  if to_regclass('private.moderation_cases') is not null then
    execute 'drop trigger if exists sync_moderation_case_status on private.moderation_cases';
    execute 'drop trigger if exists notify_admin_new_case on private.moderation_cases';
  end if;
  if to_regclass('public.posts') is not null then execute 'drop trigger if exists notify_post_moderation_event on public.posts'; end if;
  if to_regclass('public.claim_messages') is not null then execute 'drop trigger if exists notify_claim_message_moderation_event on public.claim_messages'; end if;
  if to_regclass('public.post_claims') is not null then execute 'drop trigger if exists notify_claim_details_moderation_event on public.post_claims'; end if;
end $$;

drop view if exists private.v_moderation_queue;

drop function if exists public.admin_dashboard_overview(integer);
drop function if exists public.admin_update_case(uuid,integer,text,text,text,text);
drop function if exists public.admin_get_case_audit(uuid);
drop function if exists public.admin_get_case_contact(uuid);
drop function if exists public.admin_get_case(uuid);
drop function if exists public.admin_list_user_restrictions(uuid);
drop function if exists public.admin_list_cases(text,text,text,integer,integer);
drop function if exists public.admin_add_note(uuid,text);
drop function if exists public.admin_reply_reporter(uuid,text);
drop function if exists public.admin_hide_content(uuid,text);
drop function if exists public.admin_restore_content(uuid,text);
drop function if exists public.admin_restrict_account(uuid,text,text,timestamptz);
drop function if exists public.admin_lift_restriction(uuid,text);
drop function if exists public.admin_search_users(text,text,integer,integer);
drop function if exists public.admin_revoke_sessions(uuid,uuid,text);
drop function if exists public.revoke_my_session(uuid);
drop function if exists public.admin_get_user(uuid);
drop function if exists public.admin_grant_role(uuid);
drop function if exists public.admin_revoke_role(uuid);
drop function if exists public.admin_list_items(text,text,text,boolean,boolean,timestamptz,integer,integer);
drop function if exists public.admin_get_item(uuid);
drop function if exists public.admin_get_item_contact(uuid);
drop function if exists public.admin_hide_item(uuid,text);
drop function if exists public.admin_restore_item(uuid,text);
drop function if exists public.admin_list_claims(text,text,boolean,boolean,timestamptz,integer,integer);
drop function if exists public.admin_get_claim(uuid);
drop function if exists public.admin_hide_claim_response(uuid,text);
drop function if exists public.admin_restore_claim_response(uuid,text);
drop function if exists public.list_my_reports(integer);
drop function if exists public.get_my_report_thread(uuid);
drop function if exists public.reply_to_report(uuid,text);
drop function if exists public.submit_bug_report(text,text,text,text,text,text,jsonb);
drop function if exists public.list_my_bug_reports(integer);
drop function if exists public.admin_list_bug_reports(text,text,text,integer,integer);
drop function if exists public.admin_get_bug_report(uuid);
drop function if exists public.admin_update_bug_report(uuid,integer,text,text,text);
drop function if exists public.get_my_admin_status();
drop function if exists public.get_my_account_status();
drop function if exists private.create_case_for_post_report();
drop function if exists private.create_case_for_chat_report();
drop function if exists private.create_case_for_handover_appeal();
drop function if exists private.sync_moderation_case_status();
drop function if exists private.sync_case_from_chat_report();
drop function if exists private.sync_case_from_handover_appeal();
drop function if exists private.sync_legacy_chat_report_reply();
drop function if exists private.case_auto_reply_text(text,text);
drop function if exists private.notify_admin_new_case();
drop function if exists private.notify_post_moderation_event();
drop function if exists private.notify_claim_message_moderation_event();
drop function if exists private.notify_claim_details_moderation_event();
drop function if exists private.can_view_hidden_post(uuid);
drop function if exists private.is_account_suspended();
drop function if exists private.is_account_limited();
drop function if exists private.account_restriction_level(uuid);
drop function if exists private.is_admin();

drop table if exists public.notifications;
drop table if exists private.bug_reports;
drop table if exists private.moderation_evidence;
drop table if exists private.moderation_comments;
drop table if exists private.admin_audit_log;
drop table if exists private.moderation_cases;
drop table if exists private.account_restrictions;
drop table if exists private.admin_users;

-- The post table must be removed first because it references profiles.
-- No CASCADE: unexpected dependencies cause the transaction to fail safely.
do $$ begin
  if to_regclass('public.post_claims') is not null then
    execute 'drop trigger if exists notify_claim_activity on public.post_claims';
    execute 'drop trigger if exists clear_handover_code on public.post_claims';
    execute 'drop trigger if exists safety_limit_request on public.post_claims';
  end if;
  if to_regclass('public.claim_messages') is not null then
    execute 'drop trigger if exists notify_claim_message on public.claim_messages';
  end if;
  if to_regclass('public.user_blocks') is not null then execute 'drop trigger if exists lock_block_pair on public.user_blocks'; execute 'drop trigger if exists notify_claim_safety_change on public.user_blocks'; end if;
  if to_regclass('public.posts') is not null then execute 'drop trigger if exists safety_limit_post on public.posts'; end if;
  if to_regclass('public.post_reports') is not null then execute 'drop trigger if exists safety_limit_post_report on public.post_reports'; end if;
  if to_regclass('public.chat_reports') is not null then execute 'drop trigger if exists safety_limit_chat_report on public.chat_reports'; end if;
  if to_regclass('private.handover_appeals') is not null then execute 'drop trigger if exists safety_limit_appeal on private.handover_appeals'; end if;
end $$;
drop function if exists private.notify_claim_activity();
drop function if exists private.notify_claim_message();
drop function if exists private.clear_handover_code();
drop function if exists private.lock_block_pair();
drop function if exists private.notify_claim_safety_change();
drop function if exists private.enforce_safety_rate();
drop function if exists private.require_safe_claim(uuid);
drop function if exists private.require_safe_post(uuid);
drop function if exists private.lock_user_pair(uuid,uuid);
drop function if exists public.get_claim_safety_state(uuid);
drop function if exists public.request_handover_review(uuid,text);
drop function if exists public.list_my_handover_reviews();
drop table if exists private.handover_appeals;
drop table if exists private.safety_rate_events;
drop function if exists public.generate_handover_code_unguarded(uuid);
drop function if exists public.verify_handover_code_unguarded(uuid,text,text);
drop function if exists public.complete_handover_unguarded(uuid);
drop function if exists public.get_handover_code_status_unguarded(uuid);
drop function if exists public.respond_claim_reopen_unguarded(uuid,boolean);
drop function if exists public.create_post_claim_unguarded(uuid,text);
drop function if exists public.send_claim_message_unguarded(uuid,text);
drop function if exists public.request_claim_reopen_unguarded(uuid);
drop function if exists public.register_push_device(text);
drop function if exists public.unregister_push_device(text);
drop function if exists public.get_my_sessions();
drop table if exists public.notifications;
drop table if exists private.bug_reports;
drop table if exists public.push_devices;
drop function if exists public.get_post_request_state(uuid);
drop function if exists public.request_claim_reopen(uuid);
drop function if exists public.respond_claim_reopen(uuid,boolean);
drop table if exists public.claim_reopen_requests;
drop function if exists public.create_post_claim_with_contact(uuid,text,text,text);
drop function if exists public.set_requester_claim_contact(uuid,text,text);
drop function if exists public.get_request_counterparty_contact(uuid);
drop function if exists public.get_own_request_contact(uuid);
drop function if exists public.get_accepted_request_contact(uuid);
drop function if exists public.generate_handover_code(uuid);
drop function if exists public.get_handover_code_status(uuid);
drop function if exists public.verify_handover_code(uuid,text,text);
drop function if exists public.complete_handover(uuid);
drop function if exists public.transition_post_claim_legacy(uuid,text);
drop table if exists private.requester_claim_contact;
drop table if exists private.handover_codes;
drop table if exists private.handover_attempts;
drop table if exists private.handover_issuance;
drop table if exists private.claim_message_rate_events;
drop function if exists public.create_post_claim(uuid,text);
drop function if exists public.send_claim_message(uuid,text);
drop function if exists public.report_claim_content(uuid,uuid,text);
drop function if exists public.admin_list_cases_by_category(text, text, text, integer, integer, text);
drop function if exists public.admin_list_audit_log(text, text, text, uuid, uuid, uuid, integer, integer, integer);
drop function if exists public.admin_list_audit_log(text, text, text, integer, integer, integer);
drop function if exists public.admin_get_audit_filter_options();
drop function if exists public.report_claim_content_categorized(uuid,uuid,text,text);
drop function if exists public.list_my_chat_reports(integer);
drop table if exists private.chat_report_replies;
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
drop function if exists public.get_my_profile_contact();
drop function if exists public.save_my_profile_contact(text,text);
drop function if exists public.complete_profile_onboarding();
drop table if exists private.profile_contact;
drop table if exists public.profiles;

drop function if exists private.sync_post_images();
drop function if exists private.valid_post_images(text[], uuid);
drop function if exists private.create_profile();
drop function if exists private.touch_updated_at();
drop function if exists private.is_cvsu_campus_location(double precision,double precision);
drop function if exists private.is_verified_cvsu_user();
drop function if exists private.mfa_session_allowed();
drop function if exists public.hook_restrict_signup_to_cvsu(jsonb);

commit;
