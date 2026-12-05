-- 5813 (REQ-367; docs/changes/2026-12-04-tw6jrh-w2.md): stored listing photos shrunk, and the Admin warned at 70% of storage.
-- The owner (Oct 27): "won't r2 fill up very quickly?"; the rule: stored photos shrunk to 2000 px WebP, shrunk again after
-- 90 days, an Admin warning at 70% of the bucket. (The WAL half is infra/vps/supabase/docker-compose.yml: lz4, 15 minutes.)
--   1. Program settings (Listings): photo_shrink_max_px 2000 and photo_shrink_old_days 90 (the owner's numbers),
--      photo_shrink_quality 82 (the WebP quality the site already writes, server/site-cutouts.ts), photo_shrink_old_px
--      (empty): the long side of the second shrink after 90 days. The owner gave no size for it: while it is empty the second
--      pass does not run and Settings > Usage says so.
--   2. The job (web server/photo-shrink.ts, on our server with sharp, a few photos every 5 minutes from the listing worker's
--      door): each listing photo's ORIGINAL upload (the largest file: a Drive import is camera size) is written again as a
--      WebP at most 2000 px on the long side, and once it is 90 days old at the second size. The new file replaces the old one
--      (vehicle_photos.original_path, and the studio extras and Gemini sources that point at the same file); the old file is
--      deleted after the database has the new one. A photo with a step waiting or running is left for a later run. The photos
--      the site shows are made by the worker at 1800 px already (not touched). The check-in and check-out photos are left as
--      taken: they are the evidence of the dispute packs, which embed JPEG and PNG only.
--      vehicle_photos.shrink_level: 0 as uploaded, 1 shrunk, 2 shrunk again.
--   3. The 70% warning: the storage figures (our server's file storage, and the R2 bucket of the backups) warn at 70% (the
--      usage guard's warning level, 0221: an Admin To do and the alert email), not 80%.
-- Tests: supabase/tests/99_req367_photo_shrink.sql.
set local check_function_bodies = off;

alter table program_settings
  add column if not exists photo_shrink_max_px integer not null default 2000 check (photo_shrink_max_px between 800 and 6000),
  add column if not exists photo_shrink_quality integer not null default 82 check (photo_shrink_quality between 50 and 95),
  add column if not exists photo_shrink_old_days integer not null default 90 check (photo_shrink_old_days between 7 and 3650),
  add column if not exists photo_shrink_old_px integer check (photo_shrink_old_px is null or photo_shrink_old_px between 600 and 6000);
comment on column program_settings.photo_shrink_max_px is 'REQ-367 (5813): a listing photo''s original is kept as a WebP at most this many pixels on the long side (the owner: 2000).';
comment on column program_settings.photo_shrink_quality is 'REQ-367 (5813): the WebP quality of the shrunk originals (82, as the site''s cutouts).';
comment on column program_settings.photo_shrink_old_days is 'REQ-367 (5813): after this many days a photo''s original is shrunk again (the owner: 90).';
comment on column program_settings.photo_shrink_old_px is 'REQ-367 (5813): the long side of the second shrink after photo_shrink_old_days. Empty: the second shrink does not run (the owner has not given the size).';
alter table vehicle_photos
  add column if not exists shrink_level smallint not null default 0 check (shrink_level between 0 and 2),
  add column if not exists shrunk_at timestamptz;
comment on column vehicle_photos.shrink_level is 'REQ-367 (5813): the original upload as sent (0), shrunk to photo_shrink_max_px WebP (1), shrunk again after photo_shrink_old_days (2).';
select set_config('app.settings_gen', gen_random_uuid()::text, true);

-- the photos to shrink now: their original, the size and quality asked
create function public.server_photo_shrink_due(p_limit integer default 4) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('photo', x.id, 'path', x.original_path, 'level', x.lvl,
           'px', case when x.lvl = 1 then s.photo_shrink_max_px else s.photo_shrink_old_px end, 'quality', s.photo_shrink_quality) order by x.ord, x.created_at), '[]'::jsonb)
    from app.settings() s,
         -- one row a file: a studio extra or a retake may share its original with another row (the save moves them all)
         lateral (select * from (select distinct on (ph.original_path) ph.id, ph.original_path, ph.created_at,
                         case when ph.shrink_level = 0 then 1 else 2 end as lvl, ph.shrink_level as ord
                    from vehicle_photos ph
                   where not ph.r48 and not ph.ai_generated and ph.original_path ~ '^vehicles/[0-9a-f-]{36}/original/'
                     and (ph.shrink_level = 0
                          or (ph.shrink_level = 1 and s.photo_shrink_old_px is not null and ph.created_at < now() - make_interval(days => s.photo_shrink_old_days)))
                     and not exists (select 1 from listing_jobs j join vehicle_photos o on o.id = j.vehicle_photo_id
                                      where o.original_path = ph.original_path and j.status in ('queued', 'running'))
                   order by ph.original_path, ph.shrink_level, ph.created_at) d
                   order by d.ord, d.created_at
                   limit least(greatest(coalesce(p_limit, 4), 1), 20)) x
$$;

-- the new file is the photo's original from now on (every row and Gemini source pointing at the old file)
create function public.server_photo_shrink_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare ph vehicle_photos; v_new text := nullif(p ->> 'path', ''); v_level integer := (p ->> 'level')::integer; n integer;
begin
  select * into ph from vehicle_photos where id = nullif(p ->> 'photo', '')::uuid for update;
  if ph.id is null then raise exception 'Unknown photo' using errcode = 'P0002'; end if;
  if v_level not in (1, 2) or v_level <= ph.shrink_level then return jsonb_build_object('photo', ph.id, 'saved', false); end if;
  if v_new is null or v_new !~ ('^vehicles/' || ph.vehicle_id || '/original/[A-Za-z0-9/_.-]+\.webp$') then raise exception 'Unknown file' using errcode = '22023'; end if;
  update vehicle_photos x set original_path = v_new, shrink_level = greatest(x.shrink_level, v_level), shrunk_at = now(),
         byte_size = case when x.id = ph.id then coalesce(nullif(p ->> 'bytes', '')::integer, x.byte_size) else x.byte_size end,
         width = case when x.id = ph.id then coalesce(nullif(p ->> 'width', '')::integer, x.width) else x.width end,
         height = case when x.id = ph.id then coalesce(nullif(p ->> 'height', '')::integer, x.height) else x.height end,
         mime_type = case when x.id = ph.id then 'image/webp' else x.mime_type end
   where x.vehicle_id = ph.vehicle_id and x.original_path = ph.original_path;
  get diagnostics n = row_count;
  update vehicle_photos x set r45 = jsonb_set(x.r45, '{sources}', (select jsonb_agg(case when e #>> '{}' = ph.original_path then to_jsonb(v_new) else e end) from jsonb_array_elements(x.r45 -> 'sources') e))
   where x.vehicle_id = ph.vehicle_id and jsonb_typeof(x.r45 -> 'sources') = 'array' and x.r45 -> 'sources' ? ph.original_path;
  return jsonb_build_object('photo', ph.id, 'saved', true, 'rows', n, 'old', ph.original_path);
end $$;

-- an original storage answered "not found" for is marked so it is not asked for again, by either shrink: every row that points at
-- that file (a studio extra or a retake shares it), and only while it still points at the path the job read (p.path)
create function public.server_photo_shrink_skip(p jsonb) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare ph vehicle_photos; n integer;
begin
  select * into ph from vehicle_photos where id = nullif(p ->> 'photo', '')::uuid;
  if ph.id is null or ph.original_path is distinct from nullif(p ->> 'path', '') then return 0; end if;
  update vehicle_photos x set shrink_level = 2, shrunk_at = now()
   where x.vehicle_id = ph.vehicle_id and x.original_path = ph.original_path;
  get diagnostics n = row_count;
  return n;
end $$;

-- Settings > Usage: where the shrinking stands
create function app.photo_shrink_state() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('max_px', s.photo_shrink_max_px, 'old_days', s.photo_shrink_old_days, 'old_px', s.photo_shrink_old_px,
    'waiting', (select count(*) from vehicle_photos ph where not ph.r48 and not ph.ai_generated and ph.shrink_level = 0 and ph.original_path ~ '^vehicles/[0-9a-f-]{36}/original/'),
    'shrunk', (select count(*) from vehicle_photos ph where ph.shrink_level >= 1 and not ph.r48 and not ph.ai_generated),
    'old_waiting', (select count(*) from vehicle_photos ph where not ph.r48 and not ph.ai_generated and ph.shrink_level = 1 and ph.created_at < now() - make_interval(days => s.photo_shrink_old_days)),
    'old_blocked', case when s.photo_shrink_old_px is null then format('Photos older than %s days are not shrunk again: set "photo shrink old px" (the long side in pixels) in Program settings, Listings.', s.photo_shrink_old_days) end)
    from app.settings() s
$$;

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5813;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_call = 'admin_read' and p_name = 'photo_shrink' then
    perform app.door_begin(p_user, p_aal);
    if not app.user_is_admin(p_user) then raise exception 'Admins only' using errcode = '42501'; end if;
    return app.photo_shrink_state();
  end if;
  return app.door_pre5813(p_user, p_aal, p_call, p_name, p);
end $$;
do $$
declare g text;
begin
  execute 'revoke all on function app.door(uuid, text, text, text, jsonb) from public, anon, authenticated';
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, 'app.door_pre5813(uuid, text, text, text, jsonb)', 'execute') then execute format('grant execute on function app.door(uuid, text, text, text, jsonb) to %I', g); end if;
  end loop;
end $$;

-- ================================================================ 3. the 70% warning
update usage_services set warn_bps = 7000, updated_at = now() where service in ('supabase_storage', 'r2_storage') and warn_bps > 7000;

do $$
declare f text;
begin
  foreach f in array array['public.server_photo_shrink_due(integer)', 'public.server_photo_shrink_save(jsonb)', 'public.server_photo_shrink_skip(jsonb)',
                           'app.photo_shrink_state()', 'app.door_pre5813(uuid, text, text, text, jsonb)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
