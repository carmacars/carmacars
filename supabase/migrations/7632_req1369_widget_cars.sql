-- REQ-1369 (Abbas, Dec 24: the widgets "should be 3D with the same design kit as our website, along with the actual images when
-- relevant. Maybe the cutouts"): the side cutout of the cars a widget names, and one car for a widget that names none. The same
-- cutouts the home page shows (app.site_cutouts): of a photo that is live, the person's own edit first. A car without one is left
-- out, so the widget draws its icon, never another car.
create function public.server_widget_cars(p_bookings text[], p_vehicles uuid[]) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  with want as (
    select b.booking_number k, b.vehicle_id from bookings b where b.booking_number = any (p_bookings) and b.vehicle_id is not null
    union select v::text, v from unnest(p_vehicles) v),
  pic as (
    select w.vehicle_id, c.path, c.width, c.height
      from (select distinct vehicle_id from want) w
      cross join lateral (select k.path, k.width, k.height from site_cutouts k
                           where k.vehicle_id = w.vehicle_id and nullif(k.path, '') is not null and (k.shot = 'left_cut' or (k.shot = 'left' and k.kind = 'cutout'))
                             and exists (select 1 from vehicle_photos ph where ph.vehicle_id = k.vehicle_id and ph.processed_path = k.source_path and app.photo_render_live(ph))
                           order by (k.shot = 'left_cut') desc limit 1) c)
  select jsonb_build_object(
    'cars', (select coalesce(jsonb_object_agg(w.k, jsonb_build_object('path', p.path, 'width', p.width, 'height', p.height)), '{}'::jsonb) from want w join pic p using (vehicle_id)),
    'stage', (select x - 'vehicle_id' - 'alt' from jsonb_array_elements(app.site_cutouts('left', 1)) x limit 1))
$$;
revoke all on function public.server_widget_cars(text[], uuid[]) from public, anon, authenticated;
grant execute on function public.server_widget_cars(text[], uuid[]) to service_role;
