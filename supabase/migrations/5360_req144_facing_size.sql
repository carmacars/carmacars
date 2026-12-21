-- REQ-144, owner Nov 28 22:15 (a phone screenshot of /cars: the white 2020 A-Class A220 4MATIC, car code CC-VZ43, faces
-- right while the other cars and the sample Palisade face left; the cars are different sizes in their cards): "The white
-- A-class is facing the wrong way, and also the cars should be the same size as the sample vehicle."
--
-- Cause: a render's facing was never recorded. site_cutouts.facing and the site took it from the label
-- (app.site_cutout_facing: 'left' for the side profile), and the check's nose answer (web worker.ts) was not kept in r45.
-- A render that passed before the nose rule (r48.4, 5080), or a passenger side profile the view check counts as the same
-- view, is shown as if it faced left.
--   1. r45.facing: where the live file's nose points, kept with the render: the check's nose on every pass (worker result),
--      else the view the check read, else the standard. Once: every live render gets it; CC-VZ43's side render is the
--      owner's report (it faces right).
--   2. site_cutouts.facing follows the render it was made from (a trigger, and the worker result), so the home sections
--      mirror it (web lib/slot-cars.ts) and the cards' drive-off runs the right way.
--   3. Until each redo passes, the public photos say mirror (app.public_listing_photos, the card cover app.photo_row_cover,
--      the sample cards' studio covers app.site_studio_covers), and give the car's box from its matte, so the site shows the
--      car at the sample car's size and place (web lib/car-fit.ts: CSS on the image only).
--   4. Once: every live render that faces the other way from the standard is made again (app.photo_r48_facing_redo), its
--      file kept live until the new one passes (r45.redo_live, as 5270); the check refuses a wrong facing (r48.ts
--      viewReasons wrong_direction; VIEW_WORDS now name the facing of each view).

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql set search_path = pg_catalog, pg_temp as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
  execute format('revoke all on function %s from public, anon, authenticated', p_old);
end $$;

-- ================================================================ 1. the facing of a render
-- where the nose points in each standard outside view (web r48.ts FACING, the sample drawings of features/car/studio.ts)
create function app.photo_standard_facing(p_shot text) returns text language sql immutable parallel safe as $$
  select case p_shot when 'left' then 'left' when 'front_left' then 'left' when 'rear_left' then 'right' end
$$;
-- where the nose points in a view the check reads (web r48.ts VIEW_WORDS)
create function app.photo_view_facing(p_view text) returns text language sql immutable parallel safe as $$
  select case p_view when 'left' then 'left' when 'front_left' then 'left' when 'rear_right' then 'left'
                     when 'right' then 'right' when 'front_right' then 'right' when 'rear_left' then 'right' end
$$;
-- shown mirrored: a standard outside view whose live file faces the other way
create function app.photo_render_mirror(ph vehicle_photos) returns boolean language sql stable parallel safe as $$
  select coalesce(app.photo_standard_facing(ph.shot_type) is not null and ph.r45 ->> 'facing' in ('left', 'right')
                  and ph.r45 ->> 'facing' <> app.photo_standard_facing(ph.shot_type), false)
$$;
comment on function app.photo_render_mirror(vehicle_photos) is 'REQ-144 (5360): a live studio render whose car faces the other way from the sample car (r45.facing): the site shows it mirrored until its redo passes.';

-- ================================================================ 2. the cutouts follow their render
create function app.site_cutouts_facing() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  new.facing := coalesce((select vp.r45 ->> 'facing' from vehicle_photos vp
                           where vp.vehicle_id = new.vehicle_id and vp.processed_path = new.source_path and vp.r45 ->> 'facing' in ('left', 'right')
                           order by vp.created_at desc limit 1), new.facing);
  return new;
end $$;
create trigger site_cutouts_facing before insert or update of source_path, facing on site_cutouts for each row execute function app.site_cutouts_facing();
revoke all on function app.site_cutouts_facing() from public, anon, authenticated;
grant execute on function app.site_cutouts_facing() to service_role;

-- the worker's result: a passed render records where its nose points (the check's answer), its cutouts follow
alter function app.worker_listing_result(uuid, jsonb) rename to worker_listing_result_pre5360;
create function app.worker_listing_result(p_job uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare j listing_jobs; r jsonb; ph vehicle_photos; f text;
begin
  select * into j from listing_jobs where id = p_job;
  r := app.worker_listing_result_pre5360(p_job, p);
  if j.kind = 'photo_r45' and coalesce((p #>> '{output,r45,pass}')::boolean, false) and nullif(p #>> '{output,processed_path}', '') is not null then
    select * into ph from vehicle_photos where id = j.vehicle_photo_id and processed_path = p #>> '{output,processed_path}';
    if ph.id is not null then
      f := coalesce(case when p #>> '{output,r45,nose}' in ('left', 'right') then p #>> '{output,r45,nose}' end, app.photo_standard_facing(ph.shot_type));
      update vehicle_photos set r45 = case when f is null then coalesce(r45, '{}'::jsonb) - 'facing' else coalesce(r45, '{}'::jsonb) || jsonb_build_object('facing', f) end
       where id = ph.id;
      if f is not null then
        update site_cutouts set facing = f, updated_at = now() where vehicle_id = ph.vehicle_id and source_path = ph.processed_path and facing <> f;
      end if;
      -- the cached rows (the cards' cover) were built by the step before this facing was written: built again with it
      perform app.listing_cache_refresh(array[ph.vehicle_id]);
    end if;
  end if;
  return r;
end $$;
select pg_temp.copy_grants('app.worker_listing_result(uuid, jsonb)'::regprocedure, 'app.worker_listing_result_pre5360(uuid, jsonb)'::regprocedure);

-- ================================================================ 3. the public photos: mirror and the car's box
-- the car's box in a render (the matte made from it, 5030)
create function app.photo_car_box(p_vehicle uuid, p_path text) returns jsonb language sql stable security definer set search_path = public, app, pg_temp as $$
  select k.box from site_cutouts k where k.vehicle_id = p_vehicle and k.source_path = p_path and k.kind = 'matte' and jsonb_typeof(k.box) = 'object'
   order by (k.shot = 'left') desc limit 1
$$;
-- what a public photo of a render adds: mirror (it faces the other way), box (its car)
create function app.photo_fit(p_vehicle uuid, p_path text) returns jsonb language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_strip_nulls(jsonb_build_object(
           'mirror', case when exists (select 1 from vehicle_photos vp where vp.vehicle_id = p_vehicle and vp.processed_path = p_path and app.photo_render_mirror(vp)) then true end,
           'box', app.photo_car_box(p_vehicle, p_path)))
$$;
do $$
declare f text;
begin
  foreach f in array array['app.photo_standard_facing(text)', 'app.photo_view_facing(text)', 'app.photo_render_mirror(vehicle_photos)', 'app.photo_car_box(uuid, text)', 'app.photo_fit(uuid, text)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

alter function app.public_listing_photos(uuid) rename to public_listing_photos_pre5360;
create function app.public_listing_photos(p_vehicle uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare g jsonb := app.public_listing_photos_pre5360(p_vehicle);
begin
  if jsonb_typeof(g) <> 'array' then return g; end if;
  return (select coalesce(jsonb_agg(case when jsonb_typeof(e) = 'object' and nullif(e ->> 'path', '') is not null then e || app.photo_fit(p_vehicle, e ->> 'path') else e end
                                    order by n), '[]'::jsonb)
            from jsonb_array_elements(g) with ordinality t(e, n));
end $$;
select pg_temp.copy_grants('app.public_listing_photos(uuid)'::regprocedure, 'app.public_listing_photos_pre5360(uuid)'::regprocedure);

-- the listing row's cover (the cards, app.photo_row_cover since 3701) builds its cover from the first public photo key by key
alter function app.photo_row_cover(uuid, jsonb) rename to photo_row_cover_pre5360;
create function app.photo_row_cover(p_vehicle uuid, r jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare o jsonb := app.photo_row_cover_pre5360(p_vehicle, r);
begin
  if jsonb_typeof(o -> 'cover') = 'object' and nullif(o #>> '{cover,path}', '') is not null and not coalesce((o #>> '{cover,sample}')::boolean, false) then
    o := jsonb_set(o, '{cover}', (o -> 'cover') || app.photo_fit(p_vehicle, o #>> '{cover,path}'));
  end if;
  return o;
end $$;
select pg_temp.copy_grants('app.photo_row_cover(uuid, jsonb)'::regprocedure, 'app.photo_row_cover_pre5360(uuid, jsonb)'::regprocedure);

-- the sample cards' studio covers: the cutout on the identical room, mirrored when it faces the other way, with its box
alter function app.site_studio_covers(integer) rename to site_studio_covers_pre5360;
create function app.site_studio_covers(p_limit integer default 24) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(e || jsonb_strip_nulls(jsonb_build_object(
           'mirror', case when k.facing <> coalesce(app.photo_standard_facing(k.shot), 'left') then true end,
           'box', case when jsonb_typeof(k.box) = 'object' then k.box end)) order by n), '[]'::jsonb)
    from jsonb_array_elements(app.site_studio_covers_pre5360(p_limit)) with ordinality t(e, n)
    left join lateral (select k.* from site_cutouts k where k.vehicle_id = (e ->> 'vehicle_id')::uuid and k.path = e ->> 'path'
                        order by (k.shot = coalesce(e ->> 'shot', 'left')) desc limit 1) k on true
$$;
select pg_temp.copy_grants('app.site_studio_covers(integer)'::regprocedure, 'app.site_studio_covers_pre5360(integer)'::regprocedure);

-- ================================================================ 4. once: record, mirror, make again
-- p_wrong: car codes whose side render faces the other way by a report (the owner's screenshot); returns the renders queued
create function app.photo_r48_facing_redo(p_wrong text[] default '{}') returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare n integer;
begin
  -- the facing of every live standard outside render: a report, else the view the check read on the live file, else the standard
  update vehicle_photos vp set r45 = coalesce(vp.r45, '{}'::jsonb) || jsonb_build_object('facing',
           case when vp.shot_type = 'left' and v.car_code = any (coalesce(p_wrong, '{}')) and coalesce(vp.r45 ->> 'redo_why', '') <> 'REQ-144: faces the wrong way (5360)' then 'right'
                when coalesce(vp.r45 ->> 'state', '') = 'done' and app.photo_view_facing(vp.r45 ->> 'view') is not null then app.photo_view_facing(vp.r45 ->> 'view')
                else app.photo_standard_facing(vp.shot_type) end)
    from vehicles v
   where v.id = vp.vehicle_id and vp.r48 and vp.replaced_at is null and app.photo_standard_facing(vp.shot_type) is not null
     and nullif(vp.processed_path, '') is not null
     and not (coalesce(vp.r45, '{}'::jsonb) ? 'facing');  -- recorded once: a re-run never undoes a render that passed since
  -- the cutouts made from them
  update site_cutouts k set facing = vp.r45 ->> 'facing', updated_at = now()
    from vehicle_photos vp
   where vp.vehicle_id = k.vehicle_id and vp.processed_path = k.source_path and vp.r45 ->> 'facing' in ('left', 'right') and k.facing <> vp.r45 ->> 'facing';
  -- made again, once, the old file live until the new one passes (5270 redo_live)
  update vehicle_photos vp set r45 = (coalesce(vp.r45, '{}'::jsonb) - 'reasons' - 'why')
                                  || jsonb_build_object('state', 'redo', 'tries', 0, 'at', now(), 'redo_why', 'REQ-144: faces the wrong way (5360)',
                                                        'redo_live', coalesce(nullif(vp.r45 ->> 'redo_live', ''), vp.processed_path))
   where vp.r48 and vp.replaced_at is null and app.photo_render_mirror(vp) and app.photo_render_live(vp)
     and coalesce(vp.r45 ->> 'state', '') not in ('redo', 'queued', 'running')
     and coalesce(vp.r45 ->> 'redo_why', '') <> 'REQ-144: faces the wrong way (5360)';
  get diagnostics n = row_count;
  return n;
end $$;
comment on function app.photo_r48_facing_redo(text[]) is 'REQ-144 (5360), run once: records where each live render faces (r45.facing), turns their cutouts the same way and queues again, once, every render that faces the other way from the sample car; it stays live, mirrored on the site, until its new render passes.';
revoke all on function app.photo_r48_facing_redo(text[]) from public, anon, authenticated;
grant execute on function app.photo_r48_facing_redo(text[]) to service_role;
-- the owner's report: the white A-Class (CC-VZ43) faces right
select app.photo_r48_facing_redo(array['CC-VZ43']);

-- the listing rows and the landing pages' snapshots: the mirror and the boxes
do $$
begin
  perform app.listing_cache_refresh(array(select l.vehicle_id from vehicle_listings l where l.status in ('published', 'paused')));
  perform app.seo_snapshot_refresh();
exception when undefined_function then null;
end $$;
