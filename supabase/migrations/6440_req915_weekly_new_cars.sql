-- 6440 (REQ-915, REQ-919, REQ-926; owner Dec 7 to Dec 9 2026): the new-cars email is one email a week, and it never lists a car
-- that came from an owner application.
-- The owner, Dec 7: "I think you're spamming everybody with the new cards that are posted. It's a bit much. You have to either
-- summarize them into a weekly summary of the new cards that have been added, or somehow figure out how to just be smarter".
-- Dec 9: "Why are there cars showing up for people as new additions to the fleet that aren't even new additions to the fleet?
-- Like they're cars from owner applications. For example, like the 2012 S63."
-- Cause of the volume (REQ-919): 5822 sent one email a day, to every address in the marketing audience, whenever any car was
-- listed; the owner's address is in that audience because the site collects emails from visitors. It was not a repeated send.
--   1. A car with an owner application (vehicle_onboardings.application_id) is never announced: it is the owner's car being
--      put on the site, not an addition we chose. app.marketing_car_from_application.
--   2. The batch runs on Mondays only (Toronto) and not again within 6 days of the last one; every car not announced yet is in it.
--      A Monday the job did not run is skipped: the cars go in the next Monday's email.
-- app.marketing_new_cars_due and app.marketing_new_cars_batch keep their signatures (5822); grants stay. SCHEMA_MARKER 6440.
create function app.marketing_car_from_application(p_vehicle uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from vehicle_onboardings ob where ob.vehicle_id = p_vehicle and ob.application_id is not null)
$$;
revoke all on function app.marketing_car_from_application(uuid) from public, anon, authenticated;
grant execute on function app.marketing_car_from_application(uuid) to service_role;

create or replace function app.marketing_new_cars_due(p_now timestamptz default now())
returns table (vehicle_id uuid, slug text, name text, daily_rate_cents bigint, seats smallint, transmission text, published_at timestamptz)
language sql stable security definer set search_path = public, app, pg_temp as $$
  select l.vehicle_id, l.slug, l.name, l.daily_rate_cents, l.seats, l.transmission, l.published_at
    from app.marketing_listed_cars() l
   where l.published_at >= app.marketing_new_vehicle_since()
     and app.local_date(l.published_at) < app.local_date(p_now)
     and not app.marketing_car_preexisting(l.vehicle_id)
     and not app.marketing_car_from_application(l.vehicle_id)
     and not exists (select 1 from marketing_campaign_vehicles x where x.vehicle_id = l.vehicle_id)
     and not exists (select 1 from marketing_campaigns m where m.kind = 'new_vehicle' and m.vehicle_id = l.vehicle_id)
   order by l.published_at, l.name
$$;

create or replace function app.marketing_new_cars_batch(p_now timestamptz default now()) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  s program_settings := app.settings(app.local_date(p_now));
  v_n integer;
  v_min bigint;
  v_cars jsonb;
  v_id uuid;
begin
  -- one a week: Mondays only (Toronto), and never within 6 days of the last one
  if extract(isodow from app.local_date(p_now)) <> 1 then return null; end if;
  if exists (select 1 from marketing_campaigns m where m.kind = 'new_vehicles' and m.batch_day > app.local_date(p_now) - 6) then return null; end if;
  select count(*), min(c.daily_rate_cents), coalesce(jsonb_agg(jsonb_build_object(
           'name', c.name,
           'meta', concat_ws(' ', 'From ' || app.marketing_price(c.daily_rate_cents) || ' a day.',
                             case when c.seats is not null or nullif(c.transmission, '') is not null
                                  then concat_ws(', ', c.seats || ' seats', lower(nullif(c.transmission, ''))) || '.' end),
           'url', s.notify_base_url || '/cars/' || c.slug) order by c.published_at, c.name), '[]'::jsonb)
    into v_n, v_min, v_cars
    from app.marketing_new_cars_due(p_now) c;
  if v_n = 0 then return null; end if;
  v_id := app.marketing_campaign_open('new_vehicles', jsonb_build_object(
            'headline', case when v_n = 1 then '1 new car in the fleet this week' else v_n || ' new cars in the fleet this week' end,
            'preheader_text', 'From ' || app.marketing_price(v_min) || ' a day. Ready to book now.',
            'cars', v_cars), p_now, app.local_date(p_now));
  if v_id is not null then
    insert into marketing_campaign_vehicles (vehicle_id, campaign_id, created_at)
    select c.vehicle_id, v_id, p_now from app.marketing_new_cars_due(p_now) c on conflict do nothing;
  end if;
  return v_id;
end $$;

update notification_catalogue
   set timing = 'Once a week, Monday, with the new cars of the week',
       trigger_text = replace(replace(trigger_text, 'the cars whose listing went live on one Toronto day (published', 'the cars whose listing went live since the last email (published'),
                       'in one email the next day.', 'in one email a week (Monday), never a car that came from an owner application.')
 where code = 'marketing_new_vehicles';
