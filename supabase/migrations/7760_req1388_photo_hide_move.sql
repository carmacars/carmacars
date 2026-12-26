-- 7760 (REQ-1388): an Admin hides one photo of a car from every public place and shows it again, and moves a photo that was
-- filed on the wrong car to the right one. Both on the car's Listing tab and as Admin connector tools (preview, then confirm).
--   1. vehicle_photos.hidden_at. A hidden photo was only possible for a studio view (3030: Take off the site); a car's own photo
--      came back on the site with the next job or publish that set is_public. The guard of 0566 now keeps is_public off while
--      the photo is hidden, so every public read (they all read is_public) leaves it out. Nothing is deleted.
--   2. app.photo_hide {photo, hidden}, app.photo_move {photo, vehicle}: Admins only, in the audit log.
--   3. The connector's photo_standard links: a partner car's photos are kept in vehicle-public (partners/<car>/..., REQ-1150),
--      the links named vehicle-originals and failed. Each photo also says whether it is hidden.
-- Every function is changed in place from its live definition (patch_fn). The table is changed last (REQ-1059). SCHEMA_MARKER 7760.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig); n integer := position(p_old in d);
begin
  if n = 0 then raise exception '7760: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute overlay(d placing p_new from n for length(p_old));
end $$;

-- ================================================================ 1. hidden means not public, whatever sets is_public
select pg_temp.patch_fn('app.vehicle_photos_watermark_guard()'::regprocedure,
  $o$coalesce(new.quality_flags ? 'watermark', false) then$o$, $n$(new.hidden_at is not null or coalesce(new.quality_flags ? 'watermark', false)) then$n$);
-- a studio view being made again stays live by its path (r45.redo_live), not by is_public
select pg_temp.patch_fn('app.photo_render_live(vehicle_photos)'::regprocedure, 'select coalesce((ph.r48 and', 'select ph.hidden_at is null and coalesce((ph.r48 and');
select pg_temp.patch_fn('app.photo_r48_angle(uuid, jsonb)'::regprocedure, $o$set is_public = (v_do = 'show'),$o$,
  $n$set is_public = (v_do = 'show'), hidden_at = case when v_do = 'hide' then now() end,$n$);
-- the cover, the picture of the car in lists and mail, and what a studio view is made from: never a hidden photo
select pg_temp.patch_fn('app.primary_photo(uuid)'::regprocedure, 'where ph.vehicle_id = p_vehicle and', 'where ph.vehicle_id = p_vehicle and ph.hidden_at is null and');
select pg_temp.patch_fn('app.vehicle_cover_image(uuid)'::regprocedure, 'where ph.vehicle_id = p_vehicle and', 'where ph.vehicle_id = p_vehicle and ph.hidden_at is null and');
select pg_temp.patch_fn('app.row_car_photos(uuid[])'::regprocedure, 'and ph.is_cover and', 'and ph.is_cover and ph.hidden_at is null and');
select pg_temp.patch_fn('app.photo_r48_refs(uuid, text)'::regprocedure, 'where ph.vehicle_id = p_vehicle and', 'where ph.vehicle_id = p_vehicle and ph.hidden_at is null and');
select pg_temp.patch_fn('app.photo_r48_extra_queue(uuid, integer)'::regprocedure, 'where ph.vehicle_id = p_vehicle and', 'where ph.vehicle_id = p_vehicle and ph.hidden_at is null and');

-- ================================================================ 2. hide, show, move
create function app.photo_hide(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare ph vehicle_photos; v_hide boolean := (p ->> 'hidden')::boolean; v_public boolean;
begin
  perform app.assert_admin(p_by);
  if v_hide is null then raise exception 'Say hidden true or false' using errcode = '22023'; end if;
  select * into ph from vehicle_photos where id = nullif(p ->> 'photo', '')::uuid for update;
  if ph.id is null or ph.replaced_at is not null or ph.status = 'rejected' then raise exception 'That photo is not one of the car''s photos now' using errcode = 'P0002'; end if;
  if (ph.hidden_at is not null or (ph.r48 and coalesce((ph.r45 ->> 'hidden')::boolean, false))) = v_hide then
    return jsonb_build_object('photo', ph.id, 'hidden', v_hide, 'on_site', ph.is_public, 'changed', false);
  end if;
  -- with it, the studio cut-out made from it (r48_source). Shown again: only what was approved goes back
  update vehicle_photos x set hidden_at = case when v_hide then now() end,
         is_public = not v_hide and x.status = 'approved' and nullif(x.processed_path, '') is not null
                     and not (x.ai_generated and coalesce(x.r45 ->> 'state', '') = 'flagged')
                     and (x.r48 or coalesce((select st.is_public from listing_shot_types st where st.code = x.shot_type), false)),
         r45 = case when x.r48 then coalesce(x.r45, '{}'::jsonb) || jsonb_build_object('hidden', v_hide) else x.r45 end
   where x.id = ph.id or (x.r48_source = ph.id and x.replaced_at is null);
  select is_public into v_public from vehicle_photos where id = ph.id;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  values (p_by, case when v_hide then 'photo_hidden' else 'photo_shown' end, 'vehicle_photos', ph.id::text,
          jsonb_build_object('hidden', not v_hide, 'on_site', ph.is_public), jsonb_build_object('hidden', v_hide, 'on_site', v_public));
  return jsonb_build_object('photo', ph.id, 'hidden', v_hide, 'on_site', v_public, 'changed', true);
end $$;

create function app.photo_move(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare ph vehicle_photos; v_to uuid := nullif(p ->> 'vehicle', '')::uuid; v_max integer := (app.settings()).listing_max_photos;
        v_shot text; v_redo boolean; v_intake uuid; v_cover uuid;
begin
  perform app.assert_admin(p_by);
  select * into ph from vehicle_photos where id = nullif(p ->> 'photo', '')::uuid for update;
  if ph.id is null or ph.replaced_at is not null or ph.status = 'rejected' then raise exception 'That photo is not one of the car''s photos now' using errcode = 'P0002'; end if;
  if ph.r48 or ph.ai_generated then raise exception 'This view was made for its car. Take it off the site instead of moving it' using errcode = '23514'; end if;
  if not exists (select 1 from vehicles v where v.id = v_to) then raise exception 'Choose the car the photo belongs to' using errcode = 'P0002'; end if;
  if v_to = ph.vehicle_id then raise exception 'The photo is on this car already' using errcode = '23514'; end if;
  if exists (select 1 from vehicles v where v.id in (v_to, ph.vehicle_id) and v.is_sample) then raise exception 'A sample car''s photos are not moved' using errcode = '23514'; end if;
  if app.listing_photo_count(v_to) >= v_max then
    raise exception 'This car has % photos, the most a car takes. Remove a photo before you add another.', v_max using errcode = '23514';
  end if;
  if exists (select 1 from listing_jobs j where j.vehicle_photo_id = ph.id and j.status = 'running') then
    raise exception 'This photo is being processed now. Try again in a minute' using errcode = '23514';
  end if;
  update listing_jobs set status = 'cancelled' where vehicle_photo_id = ph.id and status = 'queued' and kind <> 'resize';
  -- a view the other car already has keeps its photo: this one goes with the extra photos
  v_shot := case when app.photo_is_extra(ph.shot_type) or not exists (select 1 from vehicle_photos x where x.vehicle_id = v_to and x.shot_type = ph.shot_type
                                                                         and x.replaced_at is null and x.status <> 'rejected' and not x.r48 and not x.ai_generated) then ph.shot_type
                 when app.photo_is_exterior(ph.shot_type) then 'exterior_more' else 'other' end;
  -- an edited outside photo can carry the first car's model name on its wall: it is made again for this car (as 0660 does);
  -- so is a photo not processed yet, whose job was the first car's
  v_redo := nullif(ph.processed_path, '') is null
            or (ph.processed_path <> ph.original_path and exists (select 1 from listing_shot_types s where s.code = v_shot and s.rebackground));
  v_intake := (select i.id from listing_intakes i where i.vehicle_id = v_to order by i.created_at desc limit 1);
  if v_intake is null and v_redo then v_intake := app.photo_r48_intake(v_to); end if;
  -- the first car's studio cut-out of this photo goes with it
  update vehicle_photos set replaced_at = now(), is_public = false where r48_source = ph.id and replaced_at is null;
  update vehicle_photos x set vehicle_id = v_to, intake_id = v_intake, shot_type = v_shot,
         angle = coalesce((select s.photo_angle from listing_shot_types s where s.code = v_shot), x.angle),
         is_cover = false, sort_order = coalesce((select max(y.sort_order) + 1 from vehicle_photos y where y.vehicle_id = v_to and not y.r48), 0),
         alt_text = null, r45 = null, resort = null, photo_spec_tried = null
   where x.id = ph.id;
  if v_redo then
    update vehicle_photos set background_status = 'pending', is_public = false, plate_status = 'unchecked', plate_boxes = '[]'::jsonb,
           plate_suggestion = null, uncovered_path = null, plate_carry = null, reframed_at = now() where id = ph.id;
    perform app.enqueue_listing_job(v_intake, 'process_photo', ph.id);
  end if;
  -- the first car's cover, when this photo was it
  v_cover := (app.primary_photo(ph.vehicle_id)).id;
  if v_cover is not null then
    update vehicle_photos x set is_cover = (x.id = v_cover) where x.vehicle_id = ph.vehicle_id and x.is_cover is distinct from (x.id = v_cover);
  end if;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, before, after)
  values (p_by, 'photo_moved', 'vehicle_photos', ph.id::text, jsonb_build_object('vehicle_id', ph.vehicle_id, 'shot_type', ph.shot_type),
          jsonb_build_object('vehicle_id', v_to, 'shot_type', v_shot));
  return jsonb_build_object('photo', ph.id, 'from', ph.vehicle_id, 'vehicle', v_to, 'car', app.vehicle_name(v_to), 'shot', v_shot,
                            'made_again', v_redo, 'hidden', ph.hidden_at is not null);
end $$;
revoke all on function app.photo_hide(uuid, jsonb), app.photo_move(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.photo_hide(uuid, jsonb), app.photo_move(uuid, jsonb) to service_role;

-- the list on the Listing tab says which photos are hidden, and whether this person may hide and move
select pg_temp.patch_fn('app.photo_views(uuid, jsonb)'::regprocedure, $o$'public', ph.is_public)$o$, $n$'public', ph.is_public, 'hidden', ph.hidden_at is not null)$n$);
select pg_temp.patch_fn('app.photo_views(uuid, jsonb)'::regprocedure, $o$return jsonb_build_object($o$, $n$return jsonb_build_object('admin', app.user_is_admin(p_by),
    'cars', case when app.user_is_admin(p_by) then (select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'label', concat_ws(' · ', app.vehicle_name(v.id), v.colour, v.plate)) order by app.vehicle_name(v.id), v.id), '[]'::jsonb)
                                                     from vehicles v where v.retired_at is null and not coalesce(v.is_sample, false) and v.id::text is distinct from p ->> 'vehicle') end,$n$);

-- the door, in place (7050)
select pg_temp.patch_fn('app.door(uuid, text, text, text, jsonb)'::regprocedure, E'AS $function$\nbegin\n', E'AS $function$\nbegin\n' ||
$b$  if p_call in ('ops_do', 'admin_do') and p_name in ('photo_hide', 'photo_move') then
    perform app.door_begin(p_user, p_aal);
    return case p_name when 'photo_hide' then app.photo_hide(p_user, coalesce(p, '{}'::jsonb) - '_va') else app.photo_move(p_user, coalesce(p, '{}'::jsonb) - '_va') end;
  end if;
$b$);

-- ================================================================ 3. the connector
select pg_temp.patch_fn('app.api_action(text)'::regprocedure, 'select case p_tool', $n$select case p_tool
    when 'photo_hide' then '{"call":"admin_do","name":"photo_hide","target":"vehicle_photo"}'::jsonb
    when 'photo_move' then '{"call":"admin_do","name":"photo_move","target":"vehicle_photo"}'::jsonb$n$);
select pg_temp.patch_fn('app.api_target(text, jsonb)'::regprocedure, E'\nbegin\n', $n$
begin
  if p_target = 'vehicle_photo' then
    return (select jsonb_build_object('photo_id', ph.id, 'vehicle_id', ph.vehicle_id, 'car', app.vehicle_name(ph.vehicle_id), 'shot', ph.shot_type,
                     'hidden', ph.hidden_at is not null, 'on_site', ph.is_public, 'cover', ph.is_cover, 'admin_path', '/admin/vehicles/' || ph.vehicle_id || '?tab=listing')
              from vehicle_photos ph where ph.id::text = p ->> 'photo');
  end if;
$n$);
select pg_temp.patch_fn('app.comms_listing_files(jsonb)'::regprocedure, $o$app.comms_file('vehicle-originals',$o$,
  $n$app.comms_file(case when ph.original_path like 'partners/%' then 'vehicle-public' else 'vehicle-originals' end,$n$);
select pg_temp.patch_fn('app.comms_listing_files(jsonb)'::regprocedure, $o$'public', ph.is_public,$o$, $n$'public', ph.is_public, 'hidden', ph.hidden_at is not null,$n$);


-- ================================================================ the column, last
alter table vehicle_photos add column hidden_at timestamptz;
comment on column vehicle_photos.hidden_at is '7760: an Admin hid the photo: never public while set (app.vehicle_photos_watermark_guard), the photo is kept';

-- ================================================================ 4. an old address of a hidden or moved photo leads nowhere
-- web/src/server/photo-now.ts sends an old photo address to the photo that took its place (REQ-1323). Not for a photo that
-- was hidden, or moved off that car: the same view of the car must not answer in its place. Yes or no for one exact path.
create function public.photo_old_gone(p_path text) returns boolean
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v_car text := substring(p_path from '^(?:vehicles|partners)/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})/');
        v_name text := substring(p_path from '([A-Za-z0-9_-]+)\.[a-z]+$');
        v_own text;
begin
  v_own := coalesce(substring(v_name from '^[0-9a-f]{24}(?=-|$)'), substring(v_name from '-([0-9a-f]{8})(?:-|$)'));
  if v_car is null or v_own is null then return false; end if;
  return exists (select 1 from vehicle_photos ph
                  where (ph.id::text like v_own || '%' or ph.original_path like '%/' || v_own || '%' or ph.processed_path like '%/' || v_own || '%')
                    and ((ph.vehicle_id::text = v_car and ph.hidden_at is not null)
                         or (ph.vehicle_id::text <> v_car
                             and exists (select 1 from audit_log a where a.action = 'photo_moved' and a.entity_id = ph.id::text and a.before ->> 'vehicle_id' = v_car))));
end $$;
revoke all on function public.photo_old_gone(text) from public, anon, authenticated;
grant execute on function public.photo_old_gone(text) to service_role;

-- ================================================================ 5. the Gemini studio shows one car, and reaches past 80
-- The page asked for the first 80 views only, so a car far down the list never appeared, also from its own ?vehicle= link.
drop function public.server_studio_list(uuid, integer);
drop function app.studio_waiting_photos(integer);
create function app.studio_waiting_photos(p_limit integer default 60, p_vehicle uuid default null, p_offset integer default 0)
returns table(photo_id uuid, vehicle_id uuid, shot text, car_rank integer, job_id uuid, r45 jsonb, total bigint)
language sql stable security definer set search_path = public, app, pg_temp as $$
  with cars as (select c.vehicle_id, c.car_rank::integer as car_rank from app.photo_r48_cars() with ordinality c(vehicle_id, listed_at, car_rank))
  select ph.id, ph.vehicle_id, ph.shot_type, cars.car_rank,
         (select j.id from listing_jobs j where j.vehicle_photo_id = ph.id and j.kind = 'photo_r45' order by j.created_at desc limit 1),
         ph.r45, count(*) over ()
    from vehicle_photos ph
    join cars on cars.vehicle_id = ph.vehicle_id
   where ph.r48 and ph.replaced_at is null
     and (p_vehicle is null or ph.vehicle_id = p_vehicle)
     and ph.shot_type = any (app.photo_render_order())
     and ph.r45 ->> 'waiting' = 'no_key'
     and not exists (select 1 from listing_jobs j where j.vehicle_photo_id = ph.id and j.kind = 'photo_r45' and j.status in ('queued', 'running'))
   order by cars.car_rank, array_position(app.photo_render_order(), ph.shot_type), ph.id
   limit greatest(least(coalesce(p_limit, 60), 200), 1) offset greatest(coalesce(p_offset, 0), 0)
$$;
create function public.server_studio_list(p_admin uuid, p_limit integer default 60, p_vehicle uuid default null, p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  perform app.assert_admin(p_admin);
  return (select jsonb_build_object(
    'order', to_jsonb(app.photo_render_order()),
    'total', coalesce(max(w.total), 0),
    'items', coalesce(jsonb_agg(jsonb_build_object(
        'photo_id', w.photo_id, 'vehicle_id', w.vehicle_id, 'shot', w.shot, 'car_rank', w.car_rank,
        'car', app.photo_r45_car(w.vehicle_id),
        'slug', (select l.slug from vehicle_listings l where l.vehicle_id = w.vehicle_id order by (l.status = 'published') desc, l.created_at desc limit 1),
        'why', w.r45 ->> 'why', 'reasons', w.r45 -> 'reasons',
        'input', case when w.job_id is null then null else app.listing_job_context(w.job_id) #> '{input,r45}' end)
        order by w.car_rank, array_position(app.photo_render_order(), w.shot), w.photo_id), '[]'::jsonb))
    from app.studio_waiting_photos(p_limit, p_vehicle, p_offset) w);
end $$;
revoke all on function app.studio_waiting_photos(integer, uuid, integer), public.server_studio_list(uuid, integer, uuid, integer) from public, anon, authenticated;
grant execute on function app.studio_waiting_photos(integer, uuid, integer), public.server_studio_list(uuid, integer, uuid, integer) to service_role;
