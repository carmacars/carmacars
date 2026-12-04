-- 5740 (REQ-743, owner Dec 4 12:20): the Gemini studio. There is no Gemini API key any more (REQ-661), so every generated
-- car view is made in the Gemini app on the owner's subscription: Claude (Claude in Chrome) copies each view's source photos
-- and the site's exact words into Gemini, then pastes the image on Admin > Gemini studio. The site keys it onto the one
-- dealership room and publishes it in the standard order, exactly as an API render (web/src/features/listing/worker.ts makeR48).
--   1. server_studio_list: the views waiting for an image (a photo_r45 step answered no_key), the fleet's most wanted cars
--      first (app.photo_r48_cars) and each car's views in the owner's order (app.photo_render_order), each with its job's
--      context (the references, guide, stock photo, plate and earlier refusals the words are built from).
--   2. server_studio_fill: queue the missing views of the next cars (app.photo_r48_queue). No call is paid: the step waits
--      for the studio. The cost guard and the auto switch only govern paid renders, so they do not stop this.
--   3. server_studio_ready: asked first with p_dry for the photo's car; after the paste is stored (vehicle-originals r48-studio-<photo>), its step is queued at once;
--      local_only lets the claim take it while the photo budget is spent (nothing is spent).
-- Admin only (app.assert_admin). Tests: supabase/tests/99_req743_gemini_studio.sql. SCHEMA_MARKER 5740. Re-run safe.

create or replace function app.studio_waiting_photos(p_limit integer default 60)
returns table (photo_id uuid, vehicle_id uuid, shot text, car_rank integer, job_id uuid, r45 jsonb)
language sql stable security definer set search_path = public, app, pg_temp as $$
  with cars as (select c.vehicle_id, c.car_rank::integer as car_rank from app.photo_r48_cars() with ordinality c(vehicle_id, listed_at, car_rank))
  select ph.id, ph.vehicle_id, ph.shot_type, cars.car_rank,
         (select j.id from listing_jobs j where j.vehicle_photo_id = ph.id and j.kind = 'photo_r45' order by j.created_at desc limit 1),
         ph.r45
    from vehicle_photos ph
    join cars on cars.vehicle_id = ph.vehicle_id
   where ph.r48 and ph.replaced_at is null
     and ph.shot_type = any (app.photo_render_order())
     and ph.r45 ->> 'waiting' = 'no_key'
     and not exists (select 1 from listing_jobs j where j.vehicle_photo_id = ph.id and j.kind = 'photo_r45' and j.status in ('queued', 'running'))
   order by cars.car_rank, array_position(app.photo_render_order(), ph.shot_type)
   limit greatest(least(coalesce(p_limit, 60), 200), 1)
$$;

create or replace function public.server_studio_list(p_admin uuid, p_limit integer default 60) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  perform app.assert_admin(p_admin);
  return jsonb_build_object(
    'order', to_jsonb(app.photo_render_order()),
    'items', coalesce((select jsonb_agg(jsonb_build_object(
        'photo_id', w.photo_id, 'vehicle_id', w.vehicle_id, 'shot', w.shot, 'car_rank', w.car_rank,
        'car', app.photo_r45_car(w.vehicle_id),
        'slug', (select l.slug from vehicle_listings l where l.vehicle_id = w.vehicle_id order by (l.status = 'published') desc, l.created_at desc limit 1),
        'why', w.r45 ->> 'why', 'reasons', w.r45 -> 'reasons',
        'input', case when w.job_id is null then null else app.listing_job_context(w.job_id) #> '{input,r45}' end)
        order by w.car_rank, array_position(app.photo_render_order(), w.shot))
      from app.studio_waiting_photos(p_limit) w), '[]'::jsonb));
end $$;

create or replace function public.server_studio_fill(p_admin uuid, p_cars integer default 3) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r record; s text; n integer := 0; c integer := 0; v_n0 integer; v_id uuid;
begin
  perform app.assert_admin(p_admin);
  for r in select x.vehicle_id from app.photo_r48_cars() x loop
    exit when c >= greatest(least(coalesce(p_cars, 3), 20), 1);
    -- a car with nothing left to queue is skipped (every view made, flagged, already waiting for the studio or with a step),
    -- so each press reaches the next cars
    if not exists (select 1 from unnest(app.photo_render_order()) o(shot)
                    where not exists (select 1 from vehicle_photos ph where ph.vehicle_id = r.vehicle_id and ph.r48 and ph.replaced_at is null
                                        and ph.shot_type = o.shot
                                        and (ph.r45 ->> 'state' in ('done', 'flagged') or ph.r45 ->> 'waiting' = 'no_key'
                                             or exists (select 1 from listing_jobs j where j.vehicle_photo_id = ph.id and j.kind = 'photo_r45' and j.status in ('queued', 'running'))))) then continue; end if;
    v_n0 := n;
    foreach s in array app.photo_render_order() loop
      if exists (select 1 from vehicle_photos ph where ph.vehicle_id = r.vehicle_id and ph.r48 and ph.replaced_at is null and ph.shot_type = s and ph.r45 ->> 'waiting' = 'no_key') then continue; end if;
      v_id := app.photo_r48_queue(p_admin, r.vehicle_id, s, false);
      if v_id is not null then
        n := n + 1;
        -- claimed whatever the photo budget says: the step costs nothing, it only answers that it waits for the studio
        update listing_jobs set input = input || jsonb_build_object('local_only', true)
         where vehicle_photo_id = v_id and kind = 'photo_r45' and status = 'queued';
      end if;
    end loop;
    if n > v_n0 then c := c + 1; end if;
  end loop;
  return jsonb_build_object('cars', c, 'queued', n);
end $$;

create or replace function public.server_studio_ready(p_admin uuid, p_photo uuid, p_dry boolean default false) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare ph vehicle_photos; j listing_jobs; v_job uuid;
begin
  perform app.assert_admin(p_admin);
  select * into ph from vehicle_photos where id = p_photo for update;
  if ph.id is null or not ph.r48 or ph.replaced_at is not null then raise exception 'Not a generated view of a car' using errcode = 'P0002'; end if;
  -- only a view waiting for the studio: a made, live view is never replaced by a paste
  if coalesce(ph.r45 ->> 'waiting', '') <> 'no_key' then
    return jsonb_build_object('ok', false, 'vehicle_id', ph.vehicle_id, 'message', 'This view is not waiting for an image (it is made or being made).');
  end if;
  if exists (select 1 from listing_jobs x where x.vehicle_photo_id = ph.id and x.kind = 'photo_r45' and x.status in ('queued', 'running')) then
    return jsonb_build_object('ok', false, 'vehicle_id', ph.vehicle_id, 'message', 'This view is being made now. Paste again once it is back in the list.');
  end if;
  select * into j from listing_jobs x where x.vehicle_photo_id = ph.id and x.kind = 'photo_r45' order by x.created_at desc limit 1;
  if j.id is null then raise exception 'This view has no step to run' using errcode = 'P0002'; end if;
  -- the website asks first (p_dry) for the car, stores the paste under it, then queues the step
  if p_dry then return jsonb_build_object('ok', true, 'vehicle_id', ph.vehicle_id); end if;
  v_job := app.enqueue_listing_job(j.intake_id, 'photo_r45', ph.id,
             (j.input - 'local_only') || jsonb_build_object('local_only', true, 'by', p_admin, 'studio', true));
  update listing_jobs set next_attempt_at = now() where id = v_job;
  update vehicle_photos set r45 = (coalesce(r45, '{}'::jsonb) - 'waiting') || jsonb_build_object('state', 'queued', 'studio_at', now(), 'studio_by', p_admin)
   where id = ph.id;
  return jsonb_build_object('ok', true, 'queued', true, 'vehicle_id', ph.vehicle_id, 'job_id', v_job);
end $$;

revoke all on function app.studio_waiting_photos(integer) from public, anon, authenticated;
revoke all on function public.server_studio_list(uuid, integer) from public, anon, authenticated;
revoke all on function public.server_studio_fill(uuid, integer) from public, anon, authenticated;
revoke all on function public.server_studio_ready(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function app.studio_waiting_photos(integer) to service_role;
grant execute on function public.server_studio_list(uuid, integer) to service_role;
grant execute on function public.server_studio_fill(uuid, integer) to service_role;
grant execute on function public.server_studio_ready(uuid, uuid, boolean) to service_role;
