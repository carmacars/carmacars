-- 6695 (REQ-1102; owner Dec 12 2026): the new-car email only for a car that is ready: live, terms signed, photos made.
-- The owner, Dec 12, on a "New in the fleet: the 2023 Tesla Model Y" email sent to him that morning: "Who has this car? I'm
-- confused." Then: "It should probably be only once the car is not only live, but it has the cutouts completely done."
-- Cause: the car's listing went live on Dec 4 while it was still onboarding (owner terms unsigned, no studio photos). The
-- one-email-per-car campaign of 2520 (still the live job on Dec 4; 5822 replaced it on Dec 6) started for it and kept
-- sending in daily portions within the free email budget, 8 days later included. It checked only that the car was on the
-- site. The email had no car picture (an empty "Your vehicle" panel) because no studio photo existed.
--   1. app.marketing_car_ready: on the site (published, bookable), owner terms signed (or a company or shareholder car), and
--      its studio photos made: a live side render (the email's picture) and no view still waiting to be made.
--   2. The weekly new-cars email (6440) lists only ready cars, each with its picture.
--   3. The send step skips any new-car email (one car or the weekly list) whose cars are not ready now: the Tesla campaign's
--      remaining addresses are skipped on the next run.
-- Test accounts (users.is_test is the verify-/resend.dev address rule) were already never emailed: marketing_can_email (2520).
-- Never twice: each address gets one row per campaign (2520) and a car is in one new-cars email only (marketing_campaign_vehicles).
-- SCHEMA_MARKER 6695.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $f$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_new in d) > 0 then return; end if;
  if position(p_old in d) = 0 then raise exception '6695: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $f$;

-- ================================================================ 1. a car ready to announce, and its picture
-- the email's car picture: the car's first live side render (as every email, 3701), else null
create function app.marketing_car_photo(p_vehicle uuid) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select nullif(app.ntf_vehicle(p_vehicle) ->> 'vehicle_image_url', '')
$$;

create function app.marketing_car_ready(p_vehicle uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from public_vehicle_listings p join vehicles v on v.id = p.vehicle_id
                  where p.vehicle_id = p_vehicle and p.slug is not null and not v.is_sample and v.bookings_enabled)
     and coalesce(app.ct_now(p_vehicle) ->> 'state', '') in ('signed', 'fixed')
     and app.marketing_car_photo(p_vehicle) is not null
     and not exists (select 1 from vehicle_photos ph
                      where ph.vehicle_id = p_vehicle and ph.r48 and ph.replaced_at is null
                        and ph.shot_type = any (app.photo_render_order())
                        and coalesce(ph.r45 ->> 'state', '') in ('queued', 'redo'))
$$;
revoke all on function app.marketing_car_photo(uuid), app.marketing_car_ready(uuid) from public, anon, authenticated;
grant execute on function app.marketing_car_photo(uuid), app.marketing_car_ready(uuid) to service_role;

-- ================================================================ 2. the weekly new-cars email: ready cars only, with a picture
create or replace function app.marketing_new_cars_due(p_now timestamptz default now())
returns table (vehicle_id uuid, slug text, name text, daily_rate_cents bigint, seats smallint, transmission text, published_at timestamptz)
language sql stable security definer set search_path = public, app, pg_temp as $$
  select l.vehicle_id, l.slug, l.name, l.daily_rate_cents, l.seats, l.transmission, l.published_at
    from app.marketing_listed_cars() l
   where l.published_at >= app.marketing_new_vehicle_since()
     and app.local_date(l.published_at) < app.local_date(p_now)
     and not app.marketing_car_preexisting(l.vehicle_id)
     and not app.marketing_car_from_application(l.vehicle_id)
     and app.marketing_car_ready(l.vehicle_id)
     and not exists (select 1 from marketing_campaign_vehicles x where x.vehicle_id = l.vehicle_id)
     and not exists (select 1 from marketing_campaigns m where m.kind = 'new_vehicle' and m.vehicle_id = l.vehicle_id)
   order by l.published_at, l.name
$$;

select pg_temp.patch_fn('app.marketing_new_cars_batch(timestamptz)'::regprocedure,
$o$'url', s.notify_base_url || '/cars/' || c.slug)$o$,
$n$'url', s.notify_base_url || '/cars/' || c.slug, 'image', app.marketing_car_photo(c.vehicle_id))$n$);

-- ================================================================ 3. the send step: a car not ready now is not announced
select pg_temp.patch_fn('app.job_marketing(timestamptz)'::regprocedure,
$o$      if (x.kind = 'new_vehicle' and not exists (select 1 from app.marketing_listed_cars() l where l.vehicle_id = x.vehicle_id))
         or (x.kind = 'new_vehicles' and not exists (select 1 from marketing_campaign_vehicles cv join app.marketing_listed_cars() l on l.vehicle_id = cv.vehicle_id
                                                      where cv.campaign_id = x.campaign_id)) then$o$,
$n$      -- REQ-1102 (6695): only a car that is live with signed terms and its studio photos made
      if (x.kind = 'new_vehicle' and not app.marketing_car_ready(x.vehicle_id))
         or (x.kind = 'new_vehicles' and not exists (select 1 from marketing_campaign_vehicles cv
                                                      where cv.campaign_id = x.campaign_id and app.marketing_car_ready(cv.vehicle_id))) then$n$);
select pg_temp.patch_fn('app.job_marketing(timestamptz)'::regprocedure,
$o$reason = 'the car is no longer listed'$o$,
$n$reason = 'the car is not ready (not on the site, terms unsigned or photos not made)'$n$);

-- ================================================================ 4. the catalogue: the picture on each car, the new rule
update notification_catalogue
   set variables = (select jsonb_agg(case when e ->> 'name' = 'cars' then jsonb_set(e, '{fields}', '["image","name","meta","url"]'::jsonb) else e end)
                      from jsonb_array_elements(variables) e),
       trigger_text = replace(trigger_text, 'never a car that came from an owner application.',
                              'never a car that came from an owner application, and only a car that is ready: on the site, owner terms signed and its studio photos made (REQ-1102).')
 where code = 'marketing_new_vehicles';
update notification_catalogue
   set trigger_text = trigger_text || ' Since REQ-1102 (6695) an email still waiting is sent only while the car is ready: on the site, owner terms signed and its studio photos made.'
 where code = 'marketing_new_vehicle' and position('REQ-1102' in trigger_text) = 0;
