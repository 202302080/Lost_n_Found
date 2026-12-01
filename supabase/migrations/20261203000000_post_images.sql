-- Support up to five ordered photos while keeping the legacy cover image in sync.
begin;
alter table public.posts add column if not exists image_paths text[] not null default '{}'::text[];
update public.posts set image_paths = array[image_path] where image_path is not null and cardinality(image_paths) = 0;

create or replace function private.valid_post_images(paths text[], owner_id uuid)
returns boolean language sql immutable set search_path = '' as $$
  select paths is not null and cardinality(paths) <= 5
    and not exists (select 1 from unnest(paths) p where p is null or char_length(p) > 1024 or split_part(p, '/', 1) <> owner_id::text)
    and cardinality(paths) = (select count(distinct p) from unnest(paths) p);
$$;
revoke all on function private.valid_post_images(text[], uuid) from public, anon;
grant execute on function private.valid_post_images(text[], uuid) to authenticated;
alter table public.posts add constraint posts_image_paths_valid check (private.valid_post_images(image_paths, user_id));

create or replace function private.sync_post_images()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if cardinality(new.image_paths) = 0 and new.image_path is not null then new.image_paths := array[new.image_path]; end if;
  elsif new.image_paths is not distinct from old.image_paths and new.image_path is distinct from old.image_path then
    new.image_paths := case when new.image_path is null then '{}'::text[] else array[new.image_path] end;
  end if;
  new.image_path := new.image_paths[1];
  return new;
end;
$$;
create trigger posts_sync_images before insert or update of image_path, image_paths on public.posts
for each row execute function private.sync_post_images();
grant insert (image_paths) on public.posts to authenticated;
grant update (image_paths) on public.posts to authenticated;
commit;
