-- 6120 (REQ-808, Abbas Dec 6): the model's name behind the first photo again, and fixed per car.
-- The r48.4 studio composite (5080) drew every cover on one plain room, so the first photo lost its name (REQ-446: "the model
-- of the car such as C CLASS is no longer in the background behind the car in the primary photo"). Now:
--   1. vehicles.lettering_name: an Admin's own word for the car (the 2019 AMG GT C reads GTC); empty = from the model and trim.
--   2. ops_read vehicle_lettering_get, ops_do vehicle_lettering_set (Admin, Fleet, customer service).
--   3. photo_recompose_get gives the cover's lettering source; photo_recompose_save keeps the named room (showroom.named,
--      showroom.background = the car's own room file, so the cards' plate and drive-off matte carry the same name).
--   4. The cover redraw job (web server/cover-names.ts, from the listing door): public.cover_name_due / cover_name_save /
--      cover_name_mark draw every existing cover again from its kept car (showroom.key, else its cropped cutout) with the name;
--      a model, trim or lettering change clears the check (trigger), so the cover is drawn again within minutes.
-- Tests: supabase/tests/99_req808_cover_name.sql.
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

-- ================================================================ 1. the car's own word
alter table vehicles add column if not exists lettering_name text
  check (lettering_name is null or (btrim(lettering_name) <> '' and length(lettering_name) <= 18 and lettering_name ~ '^[A-Za-z0-9 &./+-]+$'));
comment on column vehicles.lettering_name is 'REQ-446 (6120): the word lettered behind the car on its first photo, set by an Admin (GTC for an AMG GT C); null: made from the model and trim (web features/car/studio.ts coverName).';

create function app.vehicle_cover_check_clear() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if new.model is distinct from old.model or new.trim is distinct from old.trim or new.lettering_name is distinct from old.lettering_name then
    update vehicle_photos set showroom = showroom - 'named_checked' where vehicle_id = new.id and is_cover and showroom ? 'named_checked';
  end if;
  return new;
end $$;
create trigger vehicles_cover_check_clear after update of model, trim, lettering_name on vehicles
  for each row execute function app.vehicle_cover_check_clear();

create function app.vehicle_lettering_get(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v vehicles;
begin
  if not (app.user_is_admin(p_by) or app.user_va_has(p_by, 'fleet', 'cs')) then
    raise exception 'Fleet, customer service or an Admin edits listing photos' using errcode = '42501';
  end if;
  select * into v from vehicles where id = nullif(p ->> 'vehicle_id', '')::uuid;
  if v.id is null then raise exception 'Unknown car' using errcode = 'P0002'; end if;
  return jsonb_build_object('override', v.lettering_name, 'model', v.model, 'trim', v.trim);
end $$;

create function app.vehicle_lettering_set(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_name text := nullif(upper(btrim(coalesce(p ->> 'name', ''))), '');
begin
  if not (app.user_is_admin(p_by) or app.user_va_has(p_by, 'fleet', 'cs')) then
    raise exception 'Fleet, customer service or an Admin edits listing photos' using errcode = '42501';
  end if;
  if v_name is not null and (length(v_name) > 18 or v_name !~ '^[A-Z0-9 &./+-]+$') then
    raise exception 'Use up to 18 letters, digits, spaces and - & . / +' using errcode = '22023';
  end if;
  update vehicles set lettering_name = v_name where id = nullif(p ->> 'vehicle_id', '')::uuid;
  if not found then raise exception 'Unknown car' using errcode = 'P0002'; end if;
  return jsonb_build_object('vehicle_id', p ->> 'vehicle_id', 'name', v_name);
end $$;

-- ================================================================ 2. the recompose door gives the cover's source and keeps its named room
create or replace function app.photo_recompose_get(p_by uuid, p jsonb) returns jsonb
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
    'enhance_off', ph.enhance_off, 'enhance_setting', coalesce((app.settings()).listing_photo_enhance, true),
    'is_cover', ph.is_cover, 'lettering', jsonb_build_object('override', v.lettering_name, 'model', v.model, 'trim', v.trim));
end $$;

alter function app.photo_recompose_save(uuid, jsonb) rename to photo_recompose_save_pre6120;
create function app.photo_recompose_save(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r jsonb; v_bg text := nullif(p ->> 'background', '');
begin
  if v_bg is not null and v_bg !~ '^site/cutouts/room-[a-z0-9.-]+\.jpg$' then raise exception 'Unknown file' using errcode = '22023'; end if;
  r := app.photo_recompose_save_pre6120(p_by, p);
  if p ? 'named' then
    update vehicle_photos set showroom = coalesce(showroom, '{}'::jsonb) || jsonb_build_object('named', nullif(p ->> 'named', ''), 'named_checked', now())
                                         || case when v_bg is not null then jsonb_build_object('background', v_bg) else '{}'::jsonb end
     where id = (r ->> 'photo')::uuid;
  end if;
  return r;
end $$;
select pg_temp.copy_grants('app.photo_recompose_save(uuid, jsonb)'::regprocedure, 'app.photo_recompose_save_pre6120(uuid, jsonb)'::regprocedure);

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre6120;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare p_ jsonb := coalesce(p, '{}'::jsonb) - '_va';
begin
  if (p_call = 'ops_read' and p_name = 'vehicle_lettering_get') or (p_call = 'ops_do' and p_name = 'vehicle_lettering_set') then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return case p_name when 'vehicle_lettering_get' then app.vehicle_lettering_get(p_user, p_) else app.vehicle_lettering_set(p_user, p_) end;
  end if;
  return app.door_pre6120(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre6120(uuid, text, text, text, jsonb)'::regprocedure);

-- ================================================================ 3. every existing cover drawn again with its name
-- Due: a current side-view cover whose car is kept (the keyed car, else its cropped cutout) and that was not checked in the last day
-- (a model, trim or lettering change clears the check). The job compares the word lettered (showroom.named) with the word now due.
create function public.cover_name_due(p_limit integer default 3) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(x.j), '[]'::jsonb) from (
    select jsonb_build_object('photo', ph.id, 'vehicle_id', ph.vehicle_id, 'shot', ph.shot_type,
             'file_base', app.slugify(concat_ws(' ', v.year::text, v.make, v.model, coalesce(ph.shot_type, ph.angle))) || '-' || left(ph.id::text, 8),
             'key', nullif(ph.showroom ->> 'key', ''), 'cutout', nullif(ph.showroom #>> '{crop,path}', ''), 'named', ph.showroom ->> 'named',
             'adjust', case when jsonb_typeof(ph.showroom -> 'adjust') = 'object' then ph.showroom -> 'adjust' end,
             'enhance_off', ph.enhance_off, 'enhance_setting', coalesce((app.settings()).listing_photo_enhance, true),
             'lettering', jsonb_build_object('override', v.lettering_name, 'model', v.model, 'trim', v.trim)) as j
      from vehicle_photos ph join vehicles v on v.id = ph.vehicle_id
     where ph.is_cover and ph.r48 and ph.replaced_at is null and ph.shot_type = 'left' and nullif(ph.processed_path, '') is not null and ph.processed_path !~ '^/'
       and not coalesce(v.is_sample, false) and v.retired_at is null
       and (nullif(ph.showroom ->> 'key', '') is not null or nullif(ph.showroom #>> '{crop,path}', '') is not null)
       and (ph.showroom ->> 'named_checked' is null or (ph.showroom ->> 'named_checked')::timestamptz < now() - interval '1 day')
     order by ph.showroom ->> 'named_checked' nulls first, ph.id
     limit least(greatest(coalesce(p_limit, 3), 1), 10)) x
$$;

create function public.cover_name_get(p_vehicle uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('override', v.lettering_name, 'model', v.model, 'trim', v.trim) from vehicles v where v.id = p_vehicle
$$;

create function public.cover_name_mark(p_photo uuid, p_named text) returns void
language sql security definer set search_path = public, app, pg_temp as $$
  update vehicle_photos set showroom = coalesce(showroom, '{}'::jsonb) || jsonb_build_object('named_checked', now())
                                       || case when p_named is not null then jsonb_build_object('named', p_named) else '{}'::jsonb end
   where id = p_photo and is_cover
$$;

create function public.cover_name_save(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare ph vehicle_photos; v_path text := nullif(p ->> 'processed_path', ''); v_bg text := nullif(p ->> 'background', '');
begin
  select * into ph from vehicle_photos where id = nullif(p ->> 'photo', '')::uuid for update;
  if ph.id is null or ph.replaced_at is not null or not ph.is_cover then raise exception 'That photo is not a current cover' using errcode = 'P0002'; end if;
  if v_path is null or v_path !~ ('^vehicles/' || ph.vehicle_id || '/[a-z0-9-]+-rc[0-9a-f]{6}\.jpg$') then raise exception 'Unknown file' using errcode = '22023'; end if;
  if v_bg is null or v_bg !~ '^site/cutouts/room-[a-z0-9.-]+\.jpg$' then raise exception 'Unknown room' using errcode = '22023'; end if;
  if ph.processed_path is not null then
    insert into vehicle_photo_versions (photo_id, version, processed_path, variants, preset_version, uncovered_path, plate_status, plate_boxes, plate_style, cutout, reason, created_by)
    values (ph.id, ph.edit_version, ph.processed_path, ph.variants, ph.preset_version, ph.uncovered_path, ph.plate_status, ph.plate_boxes, ph.plate_style, ph.cutout, 'recompose', null)
    on conflict (photo_id, version) do nothing;
  end if;
  update vehicle_photos set
         edit_version = edit_version + 1, processed_path = v_path,
         variants = case when jsonb_typeof(p -> 'variants') = 'array' then p -> 'variants' else '[]'::jsonb end,
         width = coalesce(nullif(p ->> 'width', '')::integer, width), height = coalesce(nullif(p ->> 'height', '')::integer, height),
         showroom = coalesce(showroom, '{}'::jsonb) || jsonb_build_object('named', nullif(p ->> 'named', ''), 'named_checked', now(), 'background', v_bg),
         r45 = case when jsonb_typeof(p -> 'car') = 'object' and jsonb_typeof(r45 #> '{gate,measures}') = 'object'
                    then jsonb_set(r45, '{gate,measures,car}', p -> 'car') else r45 end
   where id = ph.id;
  perform app.listing_cache_refresh(array[ph.vehicle_id]);
  return jsonb_build_object('photo', ph.id, 'processed_path', v_path);
end $$;
comment on function public.cover_name_save(jsonb) is 'REQ-446 (6120): a cover drawn again with its model name on our server: the new file, the version before kept, the car''s own room as its plate (the cards'' matte is made again because the file changed).';

do $$
declare f text;
begin
  foreach f in array array['app.vehicle_cover_check_clear()', 'public.cover_name_due(integer)', 'public.cover_name_get(uuid)', 'public.cover_name_mark(uuid, text)', 'public.cover_name_save(jsonb)', 'app.vehicle_lettering_get(uuid, jsonb)',
                           'app.vehicle_lettering_set(uuid, jsonb)', 'app.photo_recompose_save_pre6120(uuid, jsonb)', 'app.door_pre6120(uuid, text, text, text, jsonb)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
