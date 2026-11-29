-- Also updates projects that applied the first migration before signup names
-- were added to the profile trigger.
create or replace function private.create_profile()
returns trigger language plpgsql security definer set search_path = ''
as $$ begin
  insert into public.profiles (id, first_name, last_name)
  values (new.id, left(trim(coalesce(new.raw_user_meta_data->>'first_name', '')), 80),
          left(trim(coalesce(new.raw_user_meta_data->>'last_name', '')), 80));
  return new;
end; $$;
