begin;
-- A coarse transactional revision covers list membership, joined names and moderation.
-- A single row serializes increments, preventing committed changes from being missed.
create table private.list_cache_revision (id boolean primary key default true check (id), revision bigint not null default 0);
insert into private.list_cache_revision (id) values (true);
revoke all on private.list_cache_revision from public, anon, authenticated;
create function private.bump_list_cache_revision() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update private.list_cache_revision set revision = revision + 1 where id;
  return null;
end; $$;
revoke all on function private.bump_list_cache_revision() from public, anon, authenticated;
create trigger cache_revision_posts after insert or update or delete on public.posts for each statement execute function private.bump_list_cache_revision();
create trigger cache_revision_claims after insert or update or delete on public.post_claims for each statement execute function private.bump_list_cache_revision();
create trigger cache_revision_profiles after insert or update or delete on public.profiles for each statement execute function private.bump_list_cache_revision();
create trigger cache_revision_restrictions after insert or update or delete on private.account_restrictions for each statement execute function private.bump_list_cache_revision();
create function public.get_list_cache_revision() returns text language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not coalesce(private.is_verified_cvsu_user(), false) or not coalesce(private.mfa_session_allowed(), false) or coalesce(private.is_account_suspended(), false) then
    raise exception 'Account access is unavailable';
  end if;
  return (select revision::text from private.list_cache_revision where id);
end; $$;
revoke all on function public.get_list_cache_revision() from public, anon, authenticated;
grant execute on function public.get_list_cache_revision() to authenticated;
commit;
