-- 5741 (REQ-743, owner Dec 4 15:38 Toronto: "Make sure it's not only for your listing photos, but also for social media
-- content and marketplace photos"): the Gemini studio also makes the marketing set (Marketplace and social copies, 3030).
-- With no Gemini API key (REQ-661) each copy that needs a new scene or a lifestyle pose ends 'needs_gemini'
-- (worker.ts marketingFromStudio). The studio lists those copies with their step's input (the website view, the scene's
-- plate or reference photo, the words come from studioMovePrompt) and takes the image made in the Gemini app:
--   1. server_studio_marketing_list: the copies of each car's newest set waiting for the studio, the fleet's most wanted
--      cars first (app.photo_r48_cars), each set in its own order (the car alone, then the lifestyle shots).
--   2. server_studio_marketing_ready: asked first with p_dry for the car; after the paste is stored (vehicle-originals
--      vehicles/<car>/original/mk-studio-<copy>), the copy is queued again and app.marketing_next runs its step. The worker
--      fits the paste to the frame, checks the background changed and publishes it as the copy (no API call).
-- A marketing step is never held by the photo budget (only process_photo and resize are). Admin only (app.assert_admin).
-- Tests: supabase/tests/99_req743_gemini_studio_marketing.sql. SCHEMA_MARKER 5741. Re-run safe.

create or replace function public.server_studio_marketing_list(p_admin uuid, p_limit integer default 60) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  perform app.assert_admin(p_admin);
  return jsonb_build_object('items', coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', w.id, 'vehicle_id', w.vehicle_id, 'scene', w.scene, 'lifestyle', w.lifestyle, 'note', w.note,
             'car', app.photo_r45_car(w.vehicle_id),
             'slug', (select l.slug from vehicle_listings l where l.vehicle_id = w.vehicle_id order by (l.status = 'published') desc, l.created_at desc limit 1),
             'input', w.job_input -> 'marketing')
           order by w.car_rank nulls last, w.vehicle_id, w.sort)
      from (select m.*, c.car_rank
              from vehicle_marketing_photos m
              left join (select x.vehicle_id, x.car_rank::integer as car_rank from app.photo_r48_cars() with ordinality x(vehicle_id, listed_at, car_rank)) c
                on c.vehicle_id = m.vehicle_id
             where m.status = 'needs_gemini'
               and nullif(m.job_input #>> '{marketing,studio,path}', '') is not null
               -- only the car's newest set is shown and downloaded (1053), so only it is worth making
               and m.set_id = (select n.set_id from vehicle_marketing_photos n where n.vehicle_id = m.vehicle_id order by n.created_at desc limit 1)
             order by c.car_rank nulls last, m.vehicle_id, m.sort
             limit greatest(least(coalesce(p_limit, 60), 200), 1)) w), '[]'::jsonb));
end $$;

create or replace function public.server_studio_marketing_ready(p_admin uuid, p_copy uuid, p_dry boolean default false) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare m vehicle_marketing_photos;
begin
  perform app.assert_admin(p_admin);
  select * into m from vehicle_marketing_photos where id = p_copy for update;
  if m.id is null then raise exception 'Not a marketing copy' using errcode = 'P0002'; end if;
  -- only a copy waiting for the studio: a made copy is never replaced by a paste
  if m.status <> 'needs_gemini' or nullif(m.job_input #>> '{marketing,studio,path}', '') is null then
    return jsonb_build_object('ok', false, 'vehicle_id', m.vehicle_id, 'message', 'This copy is not waiting for an image (it is made or being made).');
  end if;
  if p_dry then return jsonb_build_object('ok', true, 'vehicle_id', m.vehicle_id); end if;
  update vehicle_marketing_photos
     set status = 'queued', job_id = null, path = null,
         note = 'Pasted from the Gemini app', job_input = job_input || jsonb_build_object('studio_by', p_admin, 'studio_at', now())
   where id = m.id;
  return jsonb_build_object('ok', true, 'queued', true, 'vehicle_id', m.vehicle_id, 'job_id', app.marketing_next(m.vehicle_id));
end $$;

revoke all on function public.server_studio_marketing_list(uuid, integer) from public, anon, authenticated;
revoke all on function public.server_studio_marketing_ready(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.server_studio_marketing_list(uuid, integer) to service_role;
grant execute on function public.server_studio_marketing_ready(uuid, uuid, boolean) to service_role;
