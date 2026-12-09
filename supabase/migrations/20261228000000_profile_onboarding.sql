begin;

-- Existing accounts retain access; new accounts complete setup after verification.
alter table public.profiles add column onboarding_completed boolean not null default false;
update public.profiles set onboarding_completed = true;

create table private.profile_contact (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  contact text not null check (contact ~ '^09[0-9]{9}$'),
  messenger text not null check (char_length(trim(messenger)) between 1 and 200)
);
revoke all on private.profile_contact from public, anon, authenticated;

create function public.get_my_profile_contact()
returns table(contact text, messenger text) language sql stable security definer set search_path = '' as $$
  select c.contact, c.messenger from private.profile_contact c
  where c.user_id = auth.uid() and coalesce(private.is_verified_cvsu_user(), false);
$$;
create function public.save_my_profile_contact(p_contact text, p_messenger text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if p_contact is null or p_contact !~ '^09[0-9]{9}$' then raise exception 'Enter an 11-digit Philippine mobile number starting with 09.'; end if;
  if p_messenger is null or char_length(trim(p_messenger)) not between 1 and 200 then raise exception 'Enter your Messenger account.'; end if;
  insert into private.profile_contact(user_id, contact, messenger) values (auth.uid(), p_contact, trim(p_messenger))
  on conflict (user_id) do update set contact = excluded.contact, messenger = excluded.messenger;
end; $$;
create function public.complete_profile_onboarding()
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if not exists (select 1 from private.profile_contact where user_id = auth.uid()) then raise exception 'Add your contact details before continuing.'; end if;
  update public.profiles set onboarding_completed = true where id = auth.uid();
end; $$;
revoke all on function public.get_my_profile_contact(), public.save_my_profile_contact(text,text), public.complete_profile_onboarding() from public, anon, authenticated;
grant execute on function public.get_my_profile_contact(), public.save_my_profile_contact(text,text), public.complete_profile_onboarding() to authenticated;
commit;
