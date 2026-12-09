begin;
-- Admin lists and dashboard include moderation data and audit activity.
create trigger cache_revision_cases after insert or update or delete on private.moderation_cases for each statement execute function private.bump_list_cache_revision();
create trigger cache_revision_audit after insert or update or delete on private.admin_audit_log for each statement execute function private.bump_list_cache_revision();
create trigger cache_revision_admins after insert or update or delete on private.admin_users for each statement execute function private.bump_list_cache_revision();
create trigger cache_revision_post_reports after insert or update or delete on public.post_reports for each statement execute function private.bump_list_cache_revision();
create trigger cache_revision_chat_reports after insert or update or delete on public.chat_reports for each statement execute function private.bump_list_cache_revision();
create trigger cache_revision_appeals after insert or update or delete on private.handover_appeals for each statement execute function private.bump_list_cache_revision();
create function public.get_admin_cache_revision() returns text language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(private.is_admin(), false) or not coalesce(private.mfa_session_allowed(), false) then
    raise exception 'Admin access required.';
  end if;
  return (select revision::text || ':' || current_date::text from private.list_cache_revision where id);
end; $$;
revoke all on function public.get_admin_cache_revision() from public, anon, authenticated;
grant execute on function public.get_admin_cache_revision() to authenticated;
commit;
