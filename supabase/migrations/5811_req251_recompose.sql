-- 5811 (REQ-251, REQ-445; docs/changes/2026-12-04-tw6jrh-w2.md): the light touch-up on every listing photo, made on our
-- server, and staff moving a studio car by hand.
-- The owner (Nov 6): "The photo editor should also like refinish the photos slightly right"; (Nov 7) "haven't cropped the
-- backgrounds perfectly. Is there a way for us to manually go in there and edit it or figure out how to move the background".
-- Before: the touch-up of 0568 (Admin "Auto-enhance listing photos", a photo's "Use original colours") ran only on the old
-- pipeline's photos; every photo Gemini made (r45 views, r48 studio views and extras) stored enhance null, and switching it
-- queued the photo to be made again by the image model (a paid call).
-- Now (web: features/listing/recompose.ts, worker.ts makeR45 and makeR48, /api/listing/recompose):
--   * Every photo the image model makes is touched up by the worker on our server (the car only on a studio view, so the room
--     stays one identical image) while the Admin setting is on and the photo's switch is off; the values are kept
--     (vehicle_photos.enhance, filed here for photo_r45 steps as 0568 did for process_photo).
--   * The keyed car (studio views and extras) or the plain photo is kept privately (vehicle_photos.showroom key, plain,
--     key_plates). The switch and "Move the car" draw the photo again from it on our server: ops_read photo_recompose_get,
--     ops_do photo_recompose_save. The approval, the place on the site and the plate decision stay; the version before is
--     kept (vehicle_photo_versions, reason recompose); a moved car's plates and its box (the cards' drive-off matte, made
--     again by the cutout job because the file changed) follow it.
-- Who: an Admin, Fleet, customer service (as photo_enhance_set). Tests: supabase/tests/99_req251_recompose.sql.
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

-- ================================================================ 1. the values of a photo the image model made
alter function app.worker_listing_result(uuid, jsonb) rename to worker_listing_result_pre5811;
create function app.worker_listing_result(p_job uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare j listing_jobs; r jsonb;
begin
  select * into j from listing_jobs where id = p_job;
  r := app.worker_listing_result_pre5811(p_job, p);
  if j.kind = 'photo_r45' and j.vehicle_photo_id is not null and coalesce((p ->> 'ok')::boolean, false)
     and coalesce((p #>> '{output,r45,pass}')::boolean, false) and (p -> 'output') ? 'enhance' then
    update vehicle_photos set enhance = case when jsonb_typeof(p #> '{output,enhance}') = 'object' then p #> '{output,enhance}' end
     where id = j.vehicle_photo_id and processed_path is not distinct from (p #>> '{output,processed_path}');
  end if;
  return r;
end $$;
select pg_temp.copy_grants('app.worker_listing_result(uuid, jsonb)'::regprocedure, 'app.worker_listing_result_pre5811(uuid, jsonb)'::regprocedure);

-- ================================================================ 2. drawn again on our server
create function app.photo_recompose_get(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare ph vehicle_photos; v vehicles;
begin
  if not (app.user_is_admin(p_by) or app.user_va_has(p_by, 'fleet', 'cs')) then
    raise exception 'Fleet, customer service or an Admin edits listing photos' using errcode = '42501';
  end if;
  select * into ph from vehicle_photos where id = nullif(p ->> 'photo', '')::uuid;
  if ph.id is null or ph.replaced_at is not null or ph.status = 'rejected' then raise exception 'That photo is not current' using errcode = 'P0002'; end if;
  select * into v from vehicles where id = ph.vehicle_id;
  return jsonb_build_object('photo', ph.id, 'vehicle_id', ph.vehicle_id, 'shot', ph.shot_type,
    'file_base', app.slugify(concat_ws(' ', v.year::text, v.make, v.model, coalesce(ph.shot_type, ph.angle))) || '-' || left(ph.id::text, 8),
    'key', nullif(ph.showroom ->> 'key', ''), 'plain', nullif(ph.showroom ->> 'plain', ''),
    'key_plates', case when jsonb_typeof(ph.showroom -> 'key_plates') = 'array' then ph.showroom -> 'key_plates' end,
    'adjust', case when jsonb_typeof(ph.showroom -> 'adjust') = 'object' then ph.showroom -> 'adjust' end,
    'enhance_off', ph.enhance_off, 'enhance_setting', coalesce((app.settings()).listing_photo_enhance, true));
end $$;

create function app.photo_recompose_save(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare ph vehicle_photos; v_path text := nullif(p ->> 'processed_path', ''); v_car jsonb := p -> 'car';
begin
  if not (app.user_is_admin(p_by) or app.user_va_has(p_by, 'fleet', 'cs')) then
    raise exception 'Fleet, customer service or an Admin edits listing photos' using errcode = '42501';
  end if;
  select * into ph from vehicle_photos where id = nullif(p ->> 'photo', '')::uuid for update;
  if ph.id is null or ph.replaced_at is not null or ph.status = 'rejected' then raise exception 'That photo is not current' using errcode = 'P0002'; end if;
  if nullif(ph.showroom ->> 'key', '') is null and nullif(ph.showroom ->> 'plain', '') is null then
    raise exception 'This photo has no kept file to draw it again from' using errcode = '23514';
  end if;
  -- the file is the server's: under the car's folder, a JPEG the route made
  if v_path is null or v_path !~ ('^vehicles/' || ph.vehicle_id || '/[a-z0-9-]+-rc[0-9a-f]{6}\.jpg$') then
    raise exception 'Unknown file' using errcode = '22023';
  end if;
  if jsonb_typeof(p -> 'adjust') not in ('object', 'null') and p ? 'adjust' then raise exception 'Unknown move' using errcode = '22023'; end if;
  if p ? 'adjust' and jsonb_typeof(p -> 'adjust') = 'object' and nullif(ph.showroom ->> 'key', '') is null then
    raise exception 'Only a studio view or a photo cut out on the studio can be moved' using errcode = '23514';
  end if;
  if ph.processed_path is not null then
    insert into vehicle_photo_versions (photo_id, version, processed_path, variants, preset_version, uncovered_path, plate_status, plate_boxes, plate_style, cutout, reason, created_by)
    values (ph.id, ph.edit_version, ph.processed_path, ph.variants, ph.preset_version, ph.uncovered_path, ph.plate_status, ph.plate_boxes, ph.plate_style, ph.cutout, 'recompose', p_by)
    on conflict (photo_id, version) do nothing;
  end if;
  update vehicle_photos set
         edit_version = edit_version + 1, processed_path = v_path,
         variants = case when jsonb_typeof(p -> 'variants') = 'array' then p -> 'variants' else '[]'::jsonb end,
         width = coalesce(nullif(p ->> 'width', '')::integer, width), height = coalesce(nullif(p ->> 'height', '')::integer, height),
         enhance = case when jsonb_typeof(p -> 'enhance') = 'object' then p -> 'enhance' end,
         enhance_off = coalesce((p ->> 'enhance_off')::boolean, enhance_off),
         showroom = case when p ? 'adjust' then coalesce(showroom, '{}'::jsonb) - 'adjust' || case when jsonb_typeof(p -> 'adjust') = 'object' then jsonb_build_object('adjust', p -> 'adjust') else '{}'::jsonb end
                         else showroom end,
         plate_boxes = case when jsonb_typeof(p -> 'plates') = 'array' then p -> 'plates' else plate_boxes end,
         r45 = case when jsonb_typeof(v_car) = 'object' and jsonb_typeof(r45 #> '{gate,measures}') = 'object'
                    then jsonb_set(jsonb_set(r45, '{gate,measures,car}', v_car), '{plates}', coalesce(p -> 'plates', r45 -> 'plates', '[]'::jsonb))
                    else r45 end
   where id = ph.id;
  perform app.listing_cache_refresh(array[ph.vehicle_id]);
  return jsonb_build_object('photo', ph.id, 'processed_path', v_path);
end $$;
comment on function app.photo_recompose_save(uuid, jsonb) is 'REQ-251, REQ-445 (5811): a listing photo drawn again on our server (the touch-up switched, a studio car moved): the new file, the version before kept, the approval and the plate decision unchanged.';

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5811;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare p_ jsonb := coalesce(p, '{}'::jsonb) - '_va';
begin
  if (p_call = 'ops_read' and p_name = 'photo_recompose_get') or (p_call = 'ops_do' and p_name = 'photo_recompose_save') then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return case p_name when 'photo_recompose_get' then app.photo_recompose_get(p_user, p_) else app.photo_recompose_save(p_user, p_) end;
  end if;
  return app.door_pre5811(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre5811(uuid, text, text, text, jsonb)'::regprocedure);

do $$
declare f text;
begin
  foreach f in array array['app.photo_recompose_get(uuid, jsonb)', 'app.photo_recompose_save(uuid, jsonb)', 'app.door_pre5811(uuid, text, text, text, jsonb)',
                           'app.worker_listing_result_pre5811(uuid, jsonb)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
