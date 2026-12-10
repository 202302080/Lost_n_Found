begin;
-- A post's location comes from its map pin. Posters pin a point inside the campus;
-- the server names it from known campus places, so the name cannot contradict
-- the pin. An optional detail (floor, room) is kept separately and cannot
-- rename the location. Older posts keep their typed location until edited.

-- Named campus areas from OpenStreetMap (ODbL, © OpenStreetMap contributors),
-- fetched 2026-12-10. Footprints are in metres east and north of 14.2 N, 120.882 E,
-- so distances can be measured directly.
create table private.campus_places (
  osm_id bigint primary key,
  name text not null check (char_length(name) between 1 and 120),
  kind text not null,
  footprint polygon not null
);
revoke all on private.campus_places from public, anon, authenticated;
alter table private.campus_places enable row level security;

insert into private.campus_places(osm_id, name, kind, footprint) values
  (1089388258, 'Cavite State University International Convention Center', 'building', '((-44.4,214.7),(-34.2,167.5),(-22.1,170.1),(-20.4,162.0),(-3.9,165.5),(-5.6,173.6),(5.8,176.0),(-4.3,223.2))'),
  (1201091425, 'College of Veterinary Medicine and Biomedical Sciences', 'building', '((-54.6,344.7),(-74.2,337.4),(-62.0,304.8),(-42.3,312.1))'),
  (1201091426, 'College of Veterinary Medicine and Biomedical Sciences', 'building', '((-32.5,306.6),(-23.9,282.1),(-31.8,278.6),(-44.0,283.2),(-55.2,299.9))'),
  (1317394562, 'New CCJ Building', 'building', '((-238.4,-190.4),(-252.1,-195.0),(-234.3,-247.5),(-220.5,-242.9))'),
  (1317394563, 'Science, Technology and Applied Research Building', 'building', '((-260.5,40.1),(-270.9,37.4),(-258.9,-9.0),(-248.5,-6.3))'),
  (1317394564, 'CEMDS New Building', 'building', '((135.3,-64.6),(121.3,-70.6),(145.1,-124.6),(159.0,-118.6))'),
  (1317394565, 'CEMDS Building', 'building', '((117.7,-72.8),(122.6,-84.0),(109.7,-89.6),(120.1,-113.1),(133.8,-107.2),(138.8,-118.6),(114.1,-129.4),(93.7,-83.3))'),
  (1317394566, 'Physical Science Building', 'building', '((-52.2,33.4),(-39.0,0.4),(-24.6,6.1),(-33.0,27.3),(-8.5,36.8),(-13.3,48.9))'),
  (1317394567, 'OGS Building', 'building', '((-43.0,-70.1),(-48.1,-72.5),(-48.0,-75.0),(-50.5,-77.1),(-41.8,-95.0),(-33.2,-90.2))'),
  (1317396744, 'College of Engineering and Information Technology', 'building', '((-126.8,-45.4),(-168.0,-54.4),(-165.5,-64.4),(-124.1,-55.5))'),
  (1317396745, 'Animal Science Building', 'building', '((3.0,342.5),(-15.6,335.3),(-0.4,296.4),(18.2,303.5))'),
  (1328774505, 'Biological Science Building', 'building', '((-13.3,48.9),(19.7,62.0),(36.2,21.3),(22.7,15.9),(11.2,44.6),(-8.5,36.8))'),
  (1370764929, 'CvSU Plaza', 'park', '((-146.5,-427.2),(-85.2,-415.2),(-82.6,-404.6),(-64.0,-400.6),(-58.5,-427.6),(-55.2,-445.8),(-51.1,-475.4),(-67.7,-474.7),(-73.5,-465.7),(-123.5,-465.4),(-141.6,-454.4))'),
  (1370764933, 'Indang Tennis Club', 'pitch', '((-217.4,-360.3),(-195.5,-355.9),(-188.4,-391.0),(-210.3,-395.4))'),
  (1370784417, 'CvSU Agri-Eco Tourism Park', 'building', '((109.2,88.6),(125.2,93.0),(128.7,80.5),(112.7,76.1))'),
  (1370784420, 'Faculty Village', 'residential', '((-447.8,51.3),(-300.1,77.9),(-292.0,49.5),(-254.6,-83.1),(-407.1,-116.8))'),
  (156572968, 'University Mall', 'building', '((3.1,-450.3),(3.8,-451.6),(4.9,-452.5),(6.6,-453.2),(8.4,-453.4),(10.4,-453.3),(12.3,-452.9),(13.8,-452.2),(14.9,-451.2),(15.6,-450.0),(16.0,-448.8),(16.0,-447.4),(15.6,-446.0),(30.3,-442.8),(30.6,-443.3),(31.0,-443.7),(31.4,-444.1),(31.9,-444.3),(32.5,-444.5),(33.2,-444.6),(33.9,-444.6),(34.6,-444.5),(34.9,-444.5),(35.2,-444.4),(35.8,-444.3),(36.4,-444.0),(36.9,-443.7),(37.4,-443.4),(37.8,-443.1),(38.1,-442.6),(38.2,-442.3),(38.3,-442.0),(69.1,-436.5),(64.8,-415.6),(35.7,-421.2),(34.6,-420.7),(33.3,-420.4),(31.8,-420.3),(30.4,-420.4),(29.0,-420.8),(27.7,-421.3),(26.5,-422.1),(25.6,-423.1),(12.0,-425.4),(11.7,-424.0),(11.0,-422.7),(9.9,-421.7),(8.6,-421.1),(7.3,-420.7),(5.8,-420.6),(4.1,-420.7),(2.6,-421.1),(1.3,-421.8),(0.1,-422.7),(-0.7,-424.2),(-1.2,-425.8),(-1.4,-427.3),(2.7,-448.6))'),
  (156572980, 'Athletic Field', 'pitch', '((-105.6,-185.5),(-105.4,-191.6),(-83.4,-283.8),(-80.1,-290.4),(-13.1,-273.7),(-13.4,-267.1),(-36.0,-174.3),(-39.1,-168.2))'),
  (156572981, 'Ladies Dormitory', 'building', '((161.2,-404.0),(178.9,-397.0),(165.4,-363.7),(167.4,-362.9),(162.8,-351.4),(125.0,-366.5),(131.6,-382.8),(149.7,-375.6))'),
  (313730416, 'High School Building', 'building', '((-148.8,-257.4),(-145.2,-270.8),(-132.3,-267.3),(-139.8,-239.6),(-178.0,-249.9),(-174.1,-264.2))'),
  (313730417, 'Laboratory High School', 'building', '((-130.9,-272.8),(-123.0,-301.7),(-167.3,-313.7),(-170.2,-303.1),(-164.6,-301.6),(-165.8,-297.1),(-139.5,-289.9),(-143.3,-276.1))'),
  (313730418, 'Quadrangle', 'building', '((-169.2,-179.6),(-168.9,-180.7),(-156.6,-227.0),(-183.6,-234.1),(-196.2,-186.7))'),
  (313730419, 'Administration Building', 'building', '((-121.8,-97.0),(-102.9,-91.6),(-95.1,-122.2),(-103.3,-136.4),(-139.4,-146.6),(-144.0,-128.5),(-118.6,-121.4),(-116.2,-116.5))'),
  (313730420, 'CSPEAR Building', 'building', '((73.2,-275.5),(86.9,-321.0),(50.3,-331.9),(46.9,-320.6),(41.3,-322.2),(33.5,-296.3),(39.9,-294.4),(37.4,-286.2))'),
  (313730545, 'Office of Student Affairs Building', 'building', '((8.9,-228.7),(11.6,-238.6),(18.2,-241.9),(19.7,-250.6),(26.5,-254.9),(29.1,-264.6),(24.9,-270.1),(27.4,-276.3),(50.0,-270.1),(45.8,-250.2),(38.2,-247.0),(36.4,-237.1),(37.7,-235.1),(37.5,-232.1),(34.0,-230.9),(32.5,-225.3),(27.8,-222.4),(10.4,-226.4))'),
  (415190481, 'Men''s Dormitory', 'building', '((48.4,-379.2),(112.2,-366.6),(115.2,-381.6),(51.4,-394.2))'),
  (415190518, 'CAFENR Building', 'building', '((42.1,-81.0),(57.9,-73.2),(79.7,-116.6),(63.9,-124.4))'),
  (419397190, 'Engineering Shops 1', 'building', '((-172.5,37.5),(-158.5,40.7),(-155.5,28.0),(-169.6,24.8))'),
  (419397191, 'Old CCJ Building', 'building', '((-215.9,-293.7),(-201.4,-351.7),(-212.9,-354.5),(-215.7,-343.3),(-225.6,-345.7),(-229.8,-328.8),(-236.9,-330.5),(-238.9,-322.9),(-231.8,-321.1),(-237.3,-299.0))'),
  (419397206, 'Old CEMDS Building', 'building', '((-92.2,21.3),(-79.7,25.2),(-62.2,-30.3),(-74.7,-34.2))'),
  (419397211, 'CED Building', 'building', '((-193.0,-109.8),(-174.4,-105.3),(-166.8,-136.2),(-179.5,-139.3),(-184.0,-121.0),(-189.9,-122.4))'),
  (419397212, 'CvSU Infirmary', 'building', '((-232.4,-263.3),(-212.3,-258.5),(-207.9,-277.0),(-228.0,-281.8))'),
  (419397215, 'Engineering Shops 3', 'building', '((-165.3,6.1),(-151.3,9.4),(-148.3,-3.4),(-162.4,-6.6))'),
  (419397222, 'Engineering Shops 4', 'building', '((-161.3,-9.5),(-147.3,-6.3),(-144.3,-19.0),(-158.3,-22.3))'),
  (419397223, 'International House 2', 'building', '((-61.0,-403.8),(3.0,-390.3),(4.7,-405.9),(-56.8,-417.8))'),
  (419397225, 'College of Arts and Sciences Building', 'building', '((-35.2,-8.4),(19.9,13.0),(26.0,-2.3),(-1.4,-12.9),(-29.2,-23.7))'),
  (419397229, 'University Chapel', 'building', '((-267.8,-145.6),(-257.9,-152.6),(-255.6,-161.7),(-263.1,-173.0),(-267.7,-169.2),(-270.5,-173.1),(-282.4,-164.3),(-279.9,-160.7),(-282.2,-159.1),(-276.0,-149.9),(-272.9,-152.0))'),
  (419397233, 'CvSU Child Development Center', 'building', '((-191.9,-42.7),(-180.6,-86.3),(-192.1,-89.3),(-200.8,-55.9),(-230.1,-62.3),(-220.2,-94.4),(-233.5,-97.9),(-246.6,-55.2))'),
  (419397234, 'Material Testing Laboratory', 'building', '((-108.2,30.2),(-96.3,33.7),(-75.7,-35.3),(-87.7,-38.9))'),
  (419397243, 'Engineering Shops 2', 'building', '((-168.9,21.9),(-154.9,25.1),(-151.9,12.4),(-165.9,9.2))'),
  (419397247, 'University Library', 'building', '((3.9,-67.9),(39.0,-52.9),(43.8,-64.0),(49.3,-61.7),(54.6,-73.9),(14.0,-91.2))'),
  (419397253, 'University Canteen', 'building', '((-286.5,-139.9),(-293.5,-107.0),(-267.6,-101.6),(-260.6,-134.4))'),
  (419397255, 'Engineering Building', 'building', '((-186.4,35.0),(-173.5,38.0),(-159.9,-21.0),(-172.8,-23.9))'),
  (419397274, 'Engineering Science Building', 'building', '((-246.3,36.8),(-220.8,42.9),(-217.9,31.0),(-225.3,29.2),(-218.7,2.3),(-236.9,-2.0))'),
  (432524575, 'Santiago M. Rolle Hall', 'building', '((-57.1,154.4),(-35.4,159.0),(-27.6,122.6),(-49.3,118.0))'),
  (432524605, 'Coffee Processing Center', 'building', '((-95.9,129.0),(-60.7,136.2),(-57.5,120.7),(-73.0,117.5),(-68.0,93.7),(-87.8,89.7))'),
  (432524606, 'Physical Plant Services', 'building', '((-213.4,99.1),(-176.8,106.4),(-167.4,67.2),(-160.7,68.5),(-158.2,59.5),(-201.2,50.5))'),
  (672305384, 'College of Nursing Building', 'building', '((-57.6,54.1),(13.3,81.1),(20.0,63.7),(-50.9,36.6))'),
  (672310089, 'Research Center', 'building', '((75.2,-30.9),(88.0,-27.0),(96.4,-54.3),(120.1,-47.0),(123.8,-58.7),(87.3,-69.9))'),
  (672310194, 'International House 1', 'building', '((75.9,-20.0),(87.1,-16.3),(88.1,-19.3),(122.1,-8.1),(117.6,5.3),(95.6,-1.9),(89.6,16.2),(112.4,23.6),(108.0,37.1),(62.4,22.1),(67.0,8.4),(77.1,11.7),(83.1,-6.3),(72.5,-9.8))'),
  (672353648, 'Hostel Tropicana', 'building', '((90.8,78.3),(95.2,65.3),(59.8,53.7),(55.4,66.8),(53.6,72.3),(48.1,70.6),(44.2,82.4),(91.3,97.8),(92.4,94.5),(95.2,86.2),(88.9,84.2))');

create function private.campus_xy(p_latitude double precision, p_longitude double precision) returns point
language sql immutable set search_path = '' as $$
  select pg_catalog.point((p_longitude - 120.882) * 107918.656, (p_latitude - 14.2) * 110574.0);
$$;
revoke all on function private.campus_xy(double precision, double precision) from public, anon, authenticated;

-- The place containing the pin, else the nearest place within 40 m, else the campus.
create function private.campus_location_label(p_latitude double precision, p_longitude double precision) returns text
language plpgsql stable security definer set search_path = '' as $$
declare v_point point := private.campus_xy(p_latitude, p_longitude); v_name text;
begin
  select cp.name into v_name from private.campus_places cp where cp.footprint OPERATOR(pg_catalog.@>) v_point order by cp.osm_id limit 1;
  if v_name is not null then return v_name; end if;
  select 'Near ' || cp.name into v_name from private.campus_places cp
    where (cp.footprint OPERATOR(pg_catalog.<->) v_point) <= 40
    order by cp.footprint OPERATOR(pg_catalog.<->) v_point, cp.osm_id limit 1;
  return coalesce(v_name, 'CvSU Indang campus');
end; $$;
revoke all on function private.campus_location_label(double precision, double precision) from public, anon;
grant execute on function private.campus_location_label(double precision, double precision) to authenticated;

-- Lets the map show the name a pin will get before posting.
create function public.describe_campus_location(p_latitude double precision, p_longitude double precision) returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(private.is_verified_cvsu_user(), false) then raise exception 'A verified CVSU account is required.'; end if;
  if p_latitude is null or p_longitude is null or not private.is_cvsu_campus_location(p_latitude, p_longitude) then raise exception 'LOCATION_OUTSIDE_CAMPUS'; end if;
  return private.campus_location_label(p_latitude, p_longitude);
end; $$;
revoke all on function public.describe_campus_location(double precision, double precision) from public, anon;
grant execute on function public.describe_campus_location(double precision, double precision) to authenticated;

alter table public.posts add column location_detail text
  check (location_detail is null or char_length(location_detail) between 1 and 120);
grant select (location_detail), insert (location_detail), update (location_detail) on public.posts to authenticated;

-- Runs as the caller so that client writes (role authenticated) can be told apart
-- from administrator, seed and maintenance writes.
create function private.set_post_location() returns trigger language plpgsql set search_path = '' as $$
begin
  new.location_detail := nullif(trim(new.location_detail), '');
  if new.latitude is not null and new.longitude is not null then
    -- Name new posts, moved pins and poster edits; system updates such as status
    -- changes or hiding keep an older post's existing name.
    if tg_op = 'INSERT' or current_user = 'authenticated'
       or (new.latitude, new.longitude) is distinct from (old.latitude, old.longitude) then
      new.location := private.campus_location_label(new.latitude, new.longitude);
    end if;
    return new;
  end if;
  if current_user = 'authenticated' then
    if tg_op = 'INSERT' or old.latitude is not null then raise exception 'LOCATION_PIN_REQUIRED'; end if;
    -- An older post without a pin must be pinned when its details are edited.
    if (new.type, new.item, new.location, new.description, new.location_detail, new.image_path, new.image_paths)
       is distinct from (old.type, old.item, old.location, old.description, old.location_detail, old.image_path, old.image_paths) then
      raise exception 'LOCATION_PIN_REQUIRED';
    end if;
  end if;
  return new;
end; $$;
revoke all on function private.set_post_location() from public, anon, authenticated;
create trigger set_post_location before insert or update on public.posts
  for each row execute function private.set_post_location();
commit;
