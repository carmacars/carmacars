-- 5810 (REQ-249, REQ-445; docs/changes/2026-12-04-tw6jrh-w2.md): a car takes up to 30 photos, none is skipped, and the
-- car's own photos go on the site once 10 are approved with a cover.
-- The owner (Nov 6, Nov 7, Nov 29 13:41 "a": 30 per car): "we should be able to add all of the photos I have for each car
-- because not every single photo must fit into one of the categories" / "Not a single one should be skipped."
--   1. program_settings.listing_max_photos (30, the owner's answer): the photos a car takes (its own photos that can go on
--      the site, not rejected, not replaced; the studio views and generated angles are not counted). The upload of one more
--      is refused with a clear message (app.record_listing_upload), every way in (the drop zone, a shot, a Drive import);
--      each way in deletes the stored file when the database refuses it, and the upload route refuses "Add photos" at the
--      most before the file is stored.
--      app.listing_capture says the count and the most, so the drop zone shows "N of 30" and sends no more than fit.
--   2. app.listing_photos_ready: 10 (listing_min_photos) of the car's own photos approved, and a cover chosen. The review's
--      "Approve and publish" publishes only then; before, it approves and holds the publish (listing_intakes.publish_when_ready)
--      and says how many are missing. A held listing publishes by itself the moment the tenth photo is approved and a cover
--      is chosen (trigger vehicle_photos_publish_when_ready; the owner gets the "live" email of app.publish_listing). A car
--      with no photo of its own is not held (it is listed with the sample photos, 0070, REQ-001).
--   3. None skipped: the public gallery of a car with studio views (5080) showed the views and at most 6 outside photos cut
--      out on the dealership; every inside, detail and further outside photo was left out. Now every approved photo of the
--      car follows, in the staff's order (an outside photo by its studio cut-out when that is live, else as it is), less a
--      photo still carrying an old Cloudflare edit (REQ-001: kept off until it is made again from its original, 5812).
--      listing_photo_r48_extras goes to 30 where it was still the default 6 (each extra is one Gemini image call inside
--      the studio's cost guard and Gemini's daily limit, 5080).
-- Tests: supabase/tests/99_req249_photos_thirty.sql. No applied migration is edited: functions are wrapped (_pre5810).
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

-- ================================================================ 1. the most photos a car takes
alter table program_settings
  add column if not exists listing_max_photos integer not null default 30 check (listing_max_photos between 10 and 200);
comment on column program_settings.listing_max_photos is 'REQ-249, REQ-445 (5810): the most photos a car takes (its own photos that can go on the site; the studio views and generated angles are not counted). The owner, Nov 29: 30. One more is refused with a message.';
alter table listing_intakes
  add column if not exists publish_when_ready boolean not null default false;
comment on column listing_intakes.publish_when_ready is 'REQ-249 (5810): the review asked to publish before 10 photos were approved with a cover; the listing publishes by itself when they are.';
-- clear this transaction's copy of the settings row: it has the old columns (0827 caches it)
select set_config('app.settings_gen', gen_random_uuid()::text, true);

-- REQ-001, REQ-445: a photo whose file is still an old edit made with Cloudflare (its cut-out, composite or transformation):
-- provider cloudflare-images, or the local steps of r35 to r44 around Cloudflare's cut-out (the studio and windows presets).
-- A photo made again by Gemini (preset gemini_*) or never edited (the original, the fake processor of the tests) is not.
create function app.photo_cf_edited(ph vehicle_photos) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select not ph.r48 and not ph.ai_generated and ph.replaced_at is null and ph.status <> 'rejected'
     and nullif(ph.processed_path, '') is not null and ph.processed_path is distinct from ph.original_path
     and coalesce(ph.preset_version, '') !~ '^gemini_'
     and (ph.provider = 'cloudflare-images' or (ph.provider = 'local' and coalesce(ph.preset_version, '') ~ '^(studio_|windows_)'))
$$;
comment on function app.photo_cf_edited(vehicle_photos) is 'REQ-001 (5810): the photo''s file is an old edit made with Cloudflare''s cut-out or transformations; it is made again from its original (5812) and kept out of the gallery''s own photos until then.';

-- the car's own photos the cap counts: a photo with no shot type (or one not in the list) counts too; only a shot type that
-- never goes on the site is left out
create function app.listing_photo_count(p_vehicle uuid) returns integer
language sql stable security definer set search_path = public, app, pg_temp as $$
  select count(*)::integer from vehicle_photos p left join listing_shot_types s on s.code = p.shot_type
   where p.vehicle_id = p_vehicle and p.replaced_at is null and p.status <> 'rejected' and not p.ai_generated and not p.r48
     and coalesce(s.is_public, true)
$$;

alter function app.record_listing_upload(uuid, uuid, jsonb) rename to record_listing_upload_pre5810;
create function app.record_listing_upload(p_by uuid, p_intake uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r jsonb := app.record_listing_upload_pre5810(p_by, p_intake, p); v_vehicle uuid; v_max integer := (app.settings()).listing_max_photos; v_n integer;
begin
  select vehicle_id into v_vehicle from listing_intakes where id = p_intake;
  v_n := app.listing_photo_count(v_vehicle);
  -- a retake of a one-photo shot replaces the earlier photo (0022): the count is the same, so it is never refused
  if v_n > v_max then
    raise exception 'This car has % photos, the most a car takes. Remove a photo before you add another.', v_max using errcode = '23514';
  end if;
  return r || jsonb_build_object('photo_count', v_n, 'max_photos', v_max);
end $$;
select pg_temp.copy_grants('app.record_listing_upload(uuid, uuid, jsonb)'::regprocedure, 'app.record_listing_upload_pre5810(uuid, uuid, jsonb)'::regprocedure);

alter function app.listing_capture(uuid, uuid) rename to listing_capture_pre5810;
create function app.listing_capture(p_by uuid, p_intake uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare r jsonb := app.listing_capture_pre5810(p_by, p_intake);
begin
  return r || jsonb_build_object('max_photos', (app.settings()).listing_max_photos,
                                 'photo_count', app.listing_photo_count((r ->> 'vehicle_id')::uuid));
end $$;
select pg_temp.copy_grants('app.listing_capture(uuid, uuid)'::regprocedure, 'app.listing_capture_pre5810(uuid, uuid)'::regprocedure);

-- ================================================================ 2. 10 approved with a cover
create function app.listing_photos_ready(p_vehicle uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  with own as (
    select p.* from vehicle_photos p join listing_shot_types s on s.code = p.shot_type and s.is_public
     where p.vehicle_id = p_vehicle and p.replaced_at is null and not p.ai_generated and not p.r48)
  select jsonb_build_object(
    'photos', (select count(*) from own where status <> 'rejected'),
    'approved', a.n, 'min', (app.settings()).listing_min_photos, 'cover', c.ok,
    'ready', a.n >= (app.settings()).listing_min_photos and c.ok,
    'missing', case when a.n < (app.settings()).listing_min_photos and not c.ok
                      then format('%s more approved photo%s and a cover', (app.settings()).listing_min_photos - a.n, case when (app.settings()).listing_min_photos - a.n = 1 then '' else 's' end)
                    when a.n < (app.settings()).listing_min_photos
                      then format('%s more approved photo%s', (app.settings()).listing_min_photos - a.n, case when (app.settings()).listing_min_photos - a.n = 1 then '' else 's' end)
                    when not c.ok then 'a cover photo' end)
    from (select count(*)::integer n from own where status = 'approved' and nullif(processed_path, '') is not null
                                              and not coalesce(quality_flags ? 'watermark', false)) a,
         (select exists (select 1 from vehicle_photos x where x.vehicle_id = p_vehicle and x.replaced_at is null and x.is_cover and x.status = 'approved'
                                                            and not coalesce(x.quality_flags ? 'watermark', false)) ok) c
$$;
comment on function app.listing_photos_ready(uuid) is 'REQ-249 (5810): the car''s own photos approved (at least listing_min_photos, no watermark) and a cover chosen: the review publishes only then.';

alter function app.review_listing(uuid, uuid, boolean, jsonb, text) rename to review_listing_pre5810;
create function app.review_listing(p_by uuid, p_intake uuid, p_approve boolean, p jsonb default '{}'::jsonb, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_vehicle uuid; r jsonb; v_ready jsonb;
begin
  p := coalesce(p, '{}'::jsonb);
  select vehicle_id into v_vehicle from listing_intakes where id = p_intake;
  -- sending back, approving without publishing, or a car with no photo of its own (the sample photos, 0070): as before
  if not p_approve or not coalesce((p ->> 'publish')::boolean, true) or v_vehicle is null
     or (app.listing_photos_ready(v_vehicle) ->> 'photos')::integer = 0 then
    if p_approve and not coalesce((p ->> 'publish')::boolean, true) then update listing_intakes set publish_when_ready = false where id = p_intake; end if;
    return app.review_listing_pre5810(p_by, p_intake, p_approve, p, p_note);
  end if;
  r := app.review_listing_pre5810(p_by, p_intake, p_approve, p || jsonb_build_object('publish', false), p_note);
  v_ready := app.listing_photos_ready(v_vehicle);
  if (v_ready ->> 'ready')::boolean then
    update listing_intakes set publish_when_ready = false where id = p_intake;
    return app.publish_listing(v_vehicle, p_by) || jsonb_build_object('intake_id', p_intake);
  end if;
  update listing_intakes set publish_when_ready = true where id = p_intake;
  return r || jsonb_build_object('publish_waiting', true, 'ready', v_ready,
    'message', format('Approved. It goes on the site by itself once it has %s (%s of %s photos approved now).',
                      v_ready ->> 'missing', v_ready ->> 'approved', v_ready ->> 'min'));
end $$;
select pg_temp.copy_grants('app.review_listing(uuid, uuid, boolean, jsonb, text)'::regprocedure, 'app.review_listing_pre5810(uuid, uuid, boolean, jsonb, text)'::regprocedure);

-- a held listing publishes itself once its photos are ready (never raises: a publish refused for another reason waits)
create function app.listing_publish_when_ready(p_vehicle uuid) returns boolean
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare i listing_intakes;
begin
  if coalesce(current_setting('app.listing_publishing', true), '') = p_vehicle::text then return false; end if;
  select * into i from listing_intakes where vehicle_id = p_vehicle and state = 'approved' and publish_when_ready order by created_at desc limit 1;
  if i.id is null or not (app.listing_photos_ready(p_vehicle) ->> 'ready')::boolean then return false; end if;
  if exists (select 1 from vehicle_listings l where l.vehicle_id = p_vehicle and l.status in ('published', 'paused')) then
    update listing_intakes set publish_when_ready = false where id = i.id;
    return false;
  end if;
  begin
    perform app.publish_listing(p_vehicle, null);
    update listing_intakes set publish_when_ready = false where id = i.id;
    return true;
  exception when others then
    return false;
  end;
end $$;

create function app.vehicle_photos_publish_when_ready() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if new.status = 'approved' and new.replaced_at is null and pg_trigger_depth() < 3
     and exists (select 1 from listing_intakes i where i.vehicle_id = new.vehicle_id and i.state = 'approved' and i.publish_when_ready) then
    perform app.listing_publish_when_ready(new.vehicle_id);
  end if;
  return null;
end $$;
create trigger vehicle_photos_publish_when_ready after update of status, is_cover, processed_path, quality_flags on vehicle_photos
  for each row execute function app.vehicle_photos_publish_when_ready();

-- ================================================================ 3. every approved photo in the gallery
alter table program_settings drop constraint if exists program_settings_listing_photo_r48_extras_check;
alter table program_settings add constraint program_settings_listing_photo_r48_extras_check check (listing_photo_r48_extras between 0 and 30);
alter table program_settings alter column listing_photo_r48_extras set default 30;
update program_settings set listing_photo_r48_extras = 30 where listing_photo_r48_extras = 6;
comment on column program_settings.listing_photo_r48_extras is 'Listing photos (5080; REQ-445, 5810: 30, every outside photo): how many of a car''s real outside photos are cut out on the dealership and shown after its standard views. Each is one Gemini image call within the studio''s cost guard.';
select set_config('app.settings_gen', gen_random_uuid()::text, true);

alter function app.public_listing_photos(uuid) rename to public_listing_photos_pre5810;
create function app.public_listing_photos(p_vehicle uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare g jsonb := app.public_listing_photos_pre5810(p_vehicle); v_more jsonb;
begin
  -- no studio view live: the gallery is the car's own photos already (5064), or the sample photos
  if jsonb_typeof(g) <> 'array' or not app.photo_has_live_render(p_vehicle) then return g; end if;
  select coalesce(jsonb_agg(jsonb_build_object('path', ph.processed_path, 'variants', coalesce(ph.variants, '[]'::jsonb),
           'alt', coalesce(nullif(btrim(ph.alt_text), ''), app.vehicle_name(p_vehicle) || ', ' || lower(coalesce(st.label, 'photo'))),
           'width', coalesce(ph.width, 1800), 'height', coalesce(ph.height, 1200), 'shot', ph.shot_type, 'label', coalesce(st.label, ph.shot_type),
           'is_cover', false) order by ph.sort_order, ph.created_at, ph.id), '[]'::jsonb)
    into v_more
    from vehicle_photos ph join listing_shot_types st on st.code = ph.shot_type and st.is_public
   where ph.vehicle_id = p_vehicle and not ph.r48 and not ph.ai_generated and ph.replaced_at is null
     and ph.status = 'approved' and ph.is_public and nullif(ph.processed_path, '') is not null and ph.processed_path !~ '^/'
     and not coalesce(ph.quality_flags ? 'watermark', false) and not app.photo_cf_edited(ph)
     and coalesce(ph.r45 ->> 'state', '') <> 'flagged'
     -- an outside photo shown by its live studio cut-out is not shown twice
     and not exists (select 1 from vehicle_photos x where x.r48_source = ph.id and app.photo_render_live(x))
     and not exists (select 1 from jsonb_array_elements(g) e where e ->> 'path' = ph.processed_path);
  return g || v_more;
end $$;
select pg_temp.copy_grants('app.public_listing_photos(uuid)'::regprocedure, 'app.public_listing_photos_pre5810(uuid)'::regprocedure);

-- ================================================================ privileges
do $$
declare f text;
begin
  foreach f in array array['app.photo_cf_edited(vehicle_photos)', 'app.listing_photo_count(uuid)', 'app.listing_photos_ready(uuid)',
                           'app.listing_publish_when_ready(uuid)', 'app.vehicle_photos_publish_when_ready()',
                           'app.record_listing_upload_pre5810(uuid, uuid, jsonb)', 'app.listing_capture_pre5810(uuid, uuid)',
                           'app.review_listing_pre5810(uuid, uuid, boolean, jsonb, text)', 'app.public_listing_photos_pre5810(uuid)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
