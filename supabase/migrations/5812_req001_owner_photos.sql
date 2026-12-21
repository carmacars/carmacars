-- 5812 (REQ-001; docs/changes/2026-12-04-tw6jrh-w2.md): every photo the owner gave is used or listed, and every old
-- Cloudflare edit is made again from its original.
-- The owner (Nov 13, Dec 4 audit): "It's every single photo that I've ever uploaded to you and given to the website that has
-- to be redone." / "Where did those photos all go?" / "the photos that were previously edited with Cloudflare are still there
-- and they look like shit. You should just be using the photos directly and using Gemini to edit them directly".
--   1. ops_read drive_import_unmatched: the owner's photos that are on no car: Drive folders with photos that were not matched
--      to a car or left out of the import, and photos skipped or failed (with why). Cars > Import photos from Drive, for an
--      Admin, Fleet and customer service (who import photos). A folder is matched there and imported again.
--   2. The flag: app.photo_cf_edited (5810) marks a photo whose file is still an old Cloudflare edit. The queue: job
--      app.job_photo_cf_redo (every 10 minutes, Program settings listing_photo_cf_redo, on) makes each again from its
--      ORIGINAL upload with Gemini (the photo_r45 step: the edit and its check), newest listed cars first, inside Gemini's
--      daily limit less the reserve for new uploads, and never while the studio's cost guard has paused it (5080). A photo
--      Gemini refuses three times is flagged and kept off the site (2840). The photo standard shows the count left.
--   3. The photo source order (listing photos, check-in and check-out photos, the licensed model photo, the sample photos) is
--      unchanged: Google Photos is not added (it is not free under REQ-661: see the change note).
-- Tests: supabase/tests/99_req001_owner_photos.sql.
set local check_function_bodies = off;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

-- ================================================================ 1. the owner's photos on no car
create function app.drive_import_unmatched(p_by uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if not app.drive_import_may(p_by) then raise exception 'An Admin, Fleet or customer service imports photos' using errcode = '42501'; end if;
  return jsonb_build_object(
    'folders', coalesce((select jsonb_agg(x.o order by x.at desc, x.path) from (
      select f.path, i.created_at as at, jsonb_build_object('import', i.id, 'folder', f.id, 'path', f.path, 'photos', f.image_count, 'link', i.root_url, 'at', i.created_at,
               'why', case when f.vehicle_id is null then 'Not matched to a car' else 'Left out of the import (' || coalesce(app.drive_import_car_label(f.vehicle_id), 'a car') || ')' end) o
        from drive_import_folders f join drive_imports i on i.id = f.import_id
       where i.status in ('importing', 'done', 'failed', 'cancelled') and f.image_count > 0 and (f.vehicle_id is null or not f.include)
         and not exists (select 1 from drive_import_files x where x.folder_id = f.id and x.state = 'done')
         -- the same Drive folder imported to a car later counts as used
         and not exists (select 1 from drive_import_folders g join drive_imports gi on gi.id = g.import_id
                          where g.drive_id = f.drive_id and g.id <> f.id and gi.created_at > i.created_at
                            and exists (select 1 from drive_import_files y where y.folder_id = g.id and y.state = 'done'))
       limit 300) x), '[]'::jsonb),
    'files', coalesce((select jsonb_agg(x.o order by x.at desc) from (
      select coalesce(d.done_at, d.created_at) as at, jsonb_build_object('import', d.import_id, 'name', d.name, 'path', f.path, 'state', d.state,
               'car', case when d.vehicle_id is not null then app.drive_import_car_label(d.vehicle_id) end, 'why', coalesce(d.reason, case d.state when 'skipped' then 'Skipped' else 'Failed' end)) o
        from drive_import_files d join drive_import_folders f on f.id = d.folder_id
       where d.state in ('skipped', 'failed') and d.photo_id is null
         and not exists (select 1 from drive_import_files y where y.drive_id = d.drive_id and y.state = 'done')
       limit 300) x), '[]'::jsonb));
end $$;
comment on function app.drive_import_unmatched(uuid, jsonb) is 'REQ-001 (5812): the owner''s Drive photos on no car: folders not matched or left out, photos skipped or failed (never imported since).';

-- ================================================================ 2. the old Cloudflare edits made again from their originals
alter table program_settings add column if not exists listing_photo_cf_redo boolean not null default true;
comment on column program_settings.listing_photo_cf_redo is 'REQ-001 (5812): every photo whose file is still an old Cloudflare edit is made again from its original with Gemini, a few at a time inside Gemini''s daily limit and the studio''s cost guard. Off: the job waits.';
select set_config('app.settings_gen', gen_random_uuid()::text, true);

create function app.photo_cf_redo_state() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('on', coalesce((app.settings()).listing_photo_cf_redo, true),
    'left', count(*) filter (where app.photo_cf_edited(ph)),
    'queued', count(*) filter (where app.photo_cf_edited(ph) and ph.r45 ->> 'state' = 'queued'),
    'flagged', count(*) filter (where app.photo_cf_edited(ph) and ph.r45 ->> 'state' = 'flagged'))
    from vehicle_photos ph
   where ph.replaced_at is null and not ph.r48 and not ph.ai_generated
     and not coalesce((select v.is_sample from vehicles v where v.id = ph.vehicle_id), true)
$$;

create function app.job_photo_cf_redo() returns text
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare ps program_settings := app.settings(); v_room integer; r record; n integer := 0;
begin
  if not coalesce(ps.listing_photo_cf_redo, true) or not coalesce(ps.listing_showroom_ai, false) then return 'off'; end if;
  if ps.listing_photo_r48_paused_at is not null and ps.listing_photo_r48_paused_at > now() - interval '24 hours' then return 'paused by the cost guard'; end if;
  v_room := least(greatest(coalesce(ps.listing_photo_r45_batch, 12) - app.photo_r45_outstanding(), 0),
                  greatest(app.photo_gemini_left(coalesce(ps.listing_photo_r45_reserve, 50)) - app.photo_r45_outstanding(), 0));
  if v_room = 0 then return 'full or waiting for Gemini'; end if;
  for r in select ph.id from app.photo_r45_cars() c join vehicle_photos ph on ph.vehicle_id = c.vehicle_id
            where app.photo_cf_edited(ph) and app.photo_r45_due(ph)
            order by c.listed_at desc, app.photo_rank(ph.shot_type), ph.sort_order, ph.id loop
    exit when n >= v_room;
    if app.photo_r45_queue(null, r.id, false) then n := n + 1; end if;
  end loop;
  return format('%s old Cloudflare edit(s) queued to be made again from the original', n);
end $$;

do $$
begin
  if to_regclass('cron.job') is not null then
    if exists (select 1 from cron.job where jobname = 'carmacars-photo-cf-redo') then perform cron.unschedule('carmacars-photo-cf-redo'); end if;
    perform cron.schedule('carmacars-photo-cf-redo', '*/10 * * * *', 'select app.job_photo_cf_redo()');
  end if;
end $$;

-- the photo standard shows the count left
alter function app.photo_r45_fleet_read(uuid, jsonb) rename to photo_r45_fleet_read_pre5812;
create function app.photo_r45_fleet_read(p_by uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  return app.photo_r45_fleet_read_pre5812(p_by, p) || jsonb_build_object('cf_redo', app.photo_cf_redo_state());
end $$;
select pg_temp.copy_grants('app.photo_r45_fleet_read(uuid, jsonb)'::regprocedure, 'app.photo_r45_fleet_read_pre5812(uuid, jsonb)'::regprocedure);

-- ================================================================ the door
alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5812;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_call = 'ops_read' and p_name = 'drive_import_unmatched' then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return app.drive_import_unmatched(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
  return app.door_pre5812(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre5812(uuid, text, text, text, jsonb)'::regprocedure);

do $$
declare f text;
begin
  foreach f in array array['app.drive_import_unmatched(uuid, jsonb)', 'app.photo_cf_redo_state()', 'app.job_photo_cf_redo()',
                           'app.photo_r45_fleet_read_pre5812(uuid, jsonb)', 'app.door_pre5812(uuid, text, text, text, jsonb)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
