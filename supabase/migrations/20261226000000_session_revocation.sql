-- Revoke sessions using the same session records Supabase Auth removes on sign-out.
-- Existing access tokens remain valid until expiry.
create function public.revoke_my_session(p_session_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or p_session_id is null then raise exception 'Session not found.'; end if;
  if not exists (select 1 from auth.sessions where user_id = auth.uid() and id::text = (auth.jwt() ->> 'session_id')) then raise exception 'Current session is unavailable.'; end if;
  if p_session_id::text = (auth.jwt() ->> 'session_id') then raise exception 'Use sign out for the current session.'; end if;
  delete from auth.sessions where id = p_session_id and user_id = auth.uid();
  if not found then raise exception 'Session not found.'; end if;
end; $$;
revoke all on function public.revoke_my_session(uuid) from public, anon, authenticated;
grant execute on function public.revoke_my_session(uuid) to authenticated;

create function public.admin_revoke_sessions(p_user_id uuid, p_session_id uuid, p_reason text)
returns integer language plpgsql security definer set search_path = '' as $$
declare removed integer; reason_text text := btrim(coalesce(p_reason, ''));
begin
  if not private.is_admin() then raise exception 'Admin access required.'; end if;
  if p_user_id is null or p_user_id = auth.uid() then raise exception 'Use your own account session controls.'; end if;
  if length(reason_text) < 5 or length(reason_text) > 1000 then raise exception 'Provide a reason between 5 and 1000 characters.'; end if;
  delete from auth.sessions where user_id = p_user_id and (p_session_id is null or id = p_session_id);
  get diagnostics removed = row_count;
  if removed = 0 then raise exception 'No matching sessions found.'; end if;
  insert into private.admin_audit_log (actor_id, action, entity_type, entity_id, detail)
  values (auth.uid(), 'sessions_revoked', 'profile', p_user_id,
    jsonb_build_object('session_id', p_session_id, 'count', removed, 'reason', reason_text));
  return removed;
end; $$;
revoke all on function public.admin_revoke_sessions(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.admin_revoke_sessions(uuid, uuid, text) to authenticated;
