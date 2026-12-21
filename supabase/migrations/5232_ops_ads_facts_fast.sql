-- 5232: the ads job and the marketing pages read the fleet's facts once a car (REQ-148, the owner Nov 28 11:04: "it seems
-- like there's server errors." and 11:17: "It says our servers are busy when trying to open the marketing page."; tests:
-- supabase/tests/99_ops_alerts_tasks_ads.sql). SCHEMA_MARKER 5232.
-- POST /api/jobs/ads failed every 5 minutes with "canceling statement due to statement timeout", and Admin > Marketing >
-- Marketplace and Listings with "The system was busy". All three read app.ads_facts (0167). Its lateral
-- (select app.ad_snapshot(v.id) s) was flattened into the row, so each of the 12 "s ->> ..." reads ran ad_snapshot again
-- (30 calls a car), and app.public_listing_photos ran 3 times a car. Measured on the test database (75 listed cars,
-- track_functions): 32.4 s, of it public_listing_photos 225 calls 30.1 s and ad_snapshot 2,250 calls. Now each car's
-- snapshot and photos are read once (offset 0 keeps the lateral a subquery of its own).
-- With the photo step below: ads_facts 1.6 s, the Marketplace read 1.6 s, the Listings read 2.0 s, the same output.
-- The ads job also failed before it wrote ads_job_state.last_run_at (one transaction), so app.ads_job_due stayed true and
-- the job ran again at every 5-minute tick. It now reads the facts only when it writes something with them (a calendar
-- month to write, or the week's drafts while they are on): the other runs need none.
-- Re-run safe: create or replace.
set local check_function_bodies = off;

create or replace function app.ads_facts() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('today', app.today(), 'site_url', (app.settings()).notify_base_url,
    'rules', jsonb_build_object('min_age', (app.settings()).min_renter_age, 'standard_min_age', (app.settings()).standard_min_age, 'max_days', (app.settings()).max_rental_days),
    'cars', coalesce((select jsonb_agg(c order by (c ->> 'taking')::boolean desc, c ->> 'name') from (
      select jsonb_build_object('vehicle_id', v.id, 'car_code', v.car_code, 'slug', l.slug, 'name', app.vehicle_name(v.id), 'year', v.year, 'make', v.make, 'model', v.model, 'trim', v.trim,
        'colour', v.colour, 'fuel', v.fuel, 'class', coalesce((select vc.label from vehicle_classes vc where vc.code = v.class::text), initcap(replace(v.class::text, '_', ' '))),
        'seats', l.seats, 'transmission', l.transmission, 'body_style', coalesce(l.body_style, v.body_type), 'features', to_jsonb(coalesce(l.features, '{}')),
        'allows_18_to_20', v.allows_18_to_20, 'no_credit_card', v.no_credit_card, 'on_fleet_policy', v.on_fleet_policy, 'is_featured', l.is_featured,
        'first_published_at', l.first_published_at, 'taking', (snap.s ->> 'taking')::boolean,
        'daily', (snap.s ->> 'daily')::bigint, 'weekend', (snap.s ->> 'weekend')::bigint, 'weekly', (snap.s ->> 'weekly')::bigint, 'monthly', (snap.s ->> 'monthly')::bigint,
        'deposit', (snap.s ->> 'deposit')::bigint, 'km', (snap.s ->> 'km')::integer, 'overage', (snap.s ->> 'overage')::integer, 'delivery', (snap.s ->> 'delivery')::bigint,
        'free_this_weekend', case when (snap.s ->> 'taking')::boolean then public.vehicle_is_available(v.id, wk.f, wk.t) else false end,
        'photos', coalesce((select jsonb_agg(jsonb_build_object('path', ph ->> 'path', 'label', ph ->> 'label', 'shot', ph ->> 'shot', 'alt', ph ->> 'alt', 'sample', coalesce((ph ->> 'sample')::boolean, false)))
                              from jsonb_array_elements(pics.p) ph), '[]'::jsonb)) as c
        from vehicles v join vehicle_listings l on l.vehicle_id = v.id
        cross join (select app.local_midnight(app.today() + ((5 - extract(isodow from app.today())::integer + 7) % 7)) + interval '17 hours' f,
                           app.local_midnight(app.today() + ((5 - extract(isodow from app.today())::integer + 7) % 7) + 2) + interval '20 hours' t offset 0) wk
        cross join lateral (select app.ad_snapshot(v.id) s offset 0) snap
        cross join lateral (select app.public_listing_photos(v.id) p offset 0) pics
       where v.retired_at is null and v.management_mode <> 'turo_only' and l.slug is not null) cars), '[]'::jsonb))
$$;

-- the job's start without the facts (0167's body, facts left to the wrapper below)
create or replace function public.server_ads_job_pre3263() returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  m meta_publishing;
  v uuid;
  n integer := 0;
  v_usable boolean;
begin
  for v in select distinct vehicle_id from ad_postings where status = 'live' loop
    n := n + app.ads_check_vehicle(v);
  end loop;
  update ads_job_state set last_run_at = now(), last_result = jsonb_build_object('ads_to_update', n) where true;
  select * into m from meta_publishing;
  v_usable := app.meta_usable(m);
  return jsonb_build_object('ads_to_update', n, 'drafts_enabled', (app.settings()).ads_social_drafts_enabled,
    'meta', jsonb_build_object('usable', v_usable, 'page_id', m.page_id, 'ig_user_id', m.ig_user_id, 'graph_version', m.graph_version,
                               'token', case when v_usable then app.crm_secret_get(m.token_ref) end),
    'due', case when v_usable then (select coalesce(jsonb_agg(app.social_draft_row(x) order by x.slot_date, x.created_at), '[]'::jsonb) from social_drafts x
                                     where x.status = 'approved' and x.slot_date <= app.today() and x.publish_attempts < 3) else '[]'::jsonb end);
end $$;

-- 3263's wrapper: the facts only when a calendar month is to be written or the week's drafts are on
create or replace function public.server_ads_job() returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := public.server_ads_job_pre3263();
  v_cal jsonb := app.social_cal_job();
  v_drafts boolean := coalesce((v ->> 'drafts_enabled')::boolean, false) and not (app.settings()).social_cal_enabled;
  v_need boolean := v_drafts or (coalesce((v_cal ->> 'enabled')::boolean, false) and jsonb_array_length(coalesce(v_cal -> 'months', '[]'::jsonb)) > 0);
begin
  return v || jsonb_build_object('calendar', v_cal, 'drafts_enabled', v_drafts, 'facts', case when v_need then app.ads_facts() end,
    'due', coalesce((select jsonb_agg(d order by n) from jsonb_array_elements(case when jsonb_typeof(v -> 'due') = 'array' then v -> 'due' else '[]'::jsonb end) with ordinality x(d, n)
                      where not exists (select 1 from social_drafts sd where sd.id = (d ->> 'id')::uuid and sd.source = 'calendar')), '[]'::jsonb));
end $$;

-- the photos of a car without photos of its own (the studio stand-ins): 2900's step read 2841's gallery once for each of
-- its references (6 times a call, each building the studio images again). Its two CTEs are now materialized: read once.
-- Same result for every car of the test database (116 of 116 equal), 8.0 s for all cars before, 2.6 s after.
CREATE OR REPLACE FUNCTION app.public_listing_photos_pre2900(p_vehicle uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'app', 'pg_temp'
AS $$
  with ph as materialized (select coalesce(app.public_listing_photos_pre2841(p_vehicle), '[]'::jsonb) as a),
       -- (studio stand-ins of a car with no photo keep their own order)
       s as materialized (select case when exists (select 1 from jsonb_array_elements(ph.a) x where coalesce((x ->> 'sample')::boolean, false)) then ph.a
                         else (select coalesce(jsonb_agg(t.e order by app.photo_rank(t.e ->> 'shot'), t.n), '[]'::jsonb)
                                 from jsonb_array_elements(ph.a) with ordinality t(e, n)) end as a
               from ph)
  select case when jsonb_array_length(s.a) = 0 or app.photo_is_exterior(s.a -> 0 ->> 'shot')
                   or not exists (select 1 from listing_shot_types st where st.code = s.a -> 0 ->> 'shot') then s.a else '[]'::jsonb end
    from s
$$;

revoke all on function app.ads_facts(), public.server_ads_job_pre3263(), public.server_ads_job() from public, anon, authenticated;
grant execute on function app.ads_facts(), public.server_ads_job_pre3263(), public.server_ads_job() to service_role;
