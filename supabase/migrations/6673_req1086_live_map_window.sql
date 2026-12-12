-- REQ-1086: the Live map kept the newest 500 pins, and 386,067 anonymous game plays (30 days) pushed out requests, forms and people on the site.
-- Now no 500 cap (safety ceiling 5000, bookings and leads first); plays and unfinished forms (phone boxes) count while recent (24 hours),
-- a person's place is their latest visit's position, however old (a renter on rent with no tracker sits where they were last on the site); requests, sent forms and bookings while active, the site visitors while live; the cap order keeps bookings, requests, forms, site visitors, games.
create or replace function app.live_map_pre0283(p_by uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp set jit = off as $$
declare
  ps program_settings := app.settings();
  v_live interval := make_interval(mins => ps.visitor_live_minutes);
  v_since timestamptz := now() - interval '30 days';
  -- 1086: the people who only played or started a form count while they are recent; requests, sent forms and bookings stay while active
  v_recent timestamptz := now() - interval '24 hours';
  v_day date := app.local_date(now());
  v_month date := date_trunc('month', v_day)::date;
  v_week date := date_trunc('week', v_day)::date;
  v_cap integer := least(greatest(coalesce((p ->> 'limit')::integer, 5000), 1), 5000);
  -- only these people (renter or browser ids): one person's pins, and the tests
  v_who uuid[] := case when jsonb_typeof(p -> 'who') = 'array' then array(select x::uuid from jsonb_array_elements_text(p -> 'who') x) end;
  -- 1080: one layer (kpi, pins or fleet), or all three when not named
  v_part text := nullif(p ->> 'part', '');
  v_failed text[] := '{}';
  v_kpi jsonb;
  v_pins jsonb;
  v_fleet jsonb;
  v_out jsonb;
begin
  perform app.assert_admin(p_by);
  if v_part is not null and v_part not in ('kpi', 'pins', 'fleet') then raise exception 'A layer of the map is kpi, pins or fleet' using errcode = '22023'; end if;
  v_out := jsonb_build_object('at', now(), 'days', 30, 'cap', v_cap, 'live_minutes', ps.visitor_live_minutes,
    -- home base: the delivery origin of Program settings (app.delivery_origin, 0027); null when not set
    'hq', app.delivery_origin());

  -- ---------------------------------------------------------------- the KPI tiles
  if v_part is null or v_part = 'kpi' then
    begin
      select jsonb_build_object(
      'active_now', (select count(*) from visitor_sessions s where s.last_seen_at > now() - v_live and s.ended_at is null and s.exclude_reason is null),
      'requests_today', (select count(*) from bookings b where b.booked_at >= app.local_midnight(v_day) and b.booking_type <> 'owner'),
      -- the same hours of yesterday, for the change under the number
      'requests_yesterday', (select count(*) from bookings b where b.booked_at >= app.local_midnight(v_day - 1) and b.booked_at < now() - interval '1 day' and b.booking_type <> 'owner'),
      'bookings_week', (select count(*) from bookings b where b.confirmed_at >= app.local_midnight(v_week) and b.booking_type <> 'owner'),
      'on_rent_now', (select count(*) from bookings b where b.status = 'on_rent' and b.booking_type <> 'owner'),
      'collected_month_cents', coalesce((select sum(case when x.kind = 'refund' then -x.amount_cents else x.amount_cents end) from payments x
                                           where x.status = 'succeeded' and x.kind in ('charge', 'capture', 'refund') and x.processed_at >= app.local_midnight(v_month)), 0)) into v_kpi;
      v_out := v_out || jsonb_build_object('kpi', v_kpi);
    exception when others then
      v_failed := v_failed || 'kpi'::text;
      raise log 'live map: the KPI tiles could not be read: %', sqlerrm;
    end;
  end if;

  -- ---------------------------------------------------------------- the pins (people), with the cars they looked at
  if v_part is null or v_part = 'pins' then
    begin
  with c0 as (
    -- renters on rent now
    select 'on_rent'::text as type, 1 as rank, coalesce(b.handed_over_at, b.pickup_at) as at, b.renter_id, null::uuid as visitor_id,
           null::uuid as session_id, null::text as name, null::text as email, null::text as phone, b.vehicle_id, b.booking_number,
           'Due back ' || to_char(b.return_at at time zone 'America/Toronto', 'Mon FMDD, FMHH12:MI am') as detail, b.id::text as ref
      from bookings b where b.status = 'on_rent' and b.booking_type <> 'owner'
    union all
    -- confirmed bookings not started
    select 'booking', 2, coalesce(b.confirmed_at, b.booked_at), b.renter_id, null, null, null, null, null, b.vehicle_id, b.booking_number,
           'Pickup ' || to_char(b.pickup_at at time zone 'America/Toronto', 'Mon FMDD, FMHH12:MI am'), b.id::text
      from bookings b where b.status = 'confirmed' and b.booking_type <> 'owner' and b.return_at > now()
    union all
    -- requests and offers in progress
    select 'request', 3, b.booked_at, b.renter_id, null, null, null, null, null, b.vehicle_id, b.booking_number,
           case b.status when 'requested' then 'Requested' when 'offered' then 'Offer sent' when 'tentative' then 'Held' else 'Awaiting payment' end
             || ', pickup ' || to_char(b.pickup_at at time zone 'America/Toronto', 'Mon FMDD'), b.id::text
      from bookings b where b.status in ('requested', 'offered', 'tentative', 'pending_payment') and b.booking_type <> 'owner' and b.booked_at > v_since
    union all
    -- forms sent (enquiries)
    select 'lead', 4, l.created_at, cc.renter_id, cc.visitor_id, null, l.name, l.email, l.phone, null, null,
           case l.kind when 'contact' then 'Contact form' when 'chat' then 'Live chat' when 'phone' then 'Phoned' when 'sample_car' then 'Asked about a car'
                       when 'owner_program' then 'Owner program' when 'launch_notice' then 'Launch notice' else 'Enquiry' end, l.id::text
      from leads l
      left join lateral (select x.visitor_id, x.renter_id from contact_captures x where x.lead_id = l.id order by x.last_at desc limit 1) cc on true
     where l.created_at > v_since and l.status not in ('spam', 'closed') and l.kind not in ('turo_guest', 'insurer')
    union all
    -- contact details typed into a form not sent
    select 'draft', 5, x.last_at, x.renter_id, x.visitor_id, null, x.name, x.email, x.phone, null, null,
           'Started the ' || app.capture_form_label(x.form) || coalesce(' (' || nullif(fd.step, '') || ')', ''), x.id::text
      from contact_captures x left join form_drafts fd on fd.id = x.draft_id
     where x.done_at is null and x.last_at > v_recent and x.form <> 'game'
    union all
    -- discount games played (one per browser: the latest)
    select 'game', 6, coalesce(gp.claimed_at, gp.created_at), gc.renter_id, gp.visitor_id, gp.session_id, gc.first_name, gc.email, gc.phone, null, null,
           -- 1080: the prize's words are written for the pins kept only (below)
           null::text, gp.id::text
      from (select distinct on (g.visitor_id) g.* from game_plays g where g.created_at > v_recent order by g.visitor_id, g.created_at desc) gp
      left join game_claims gc on gc.play_id = gp.id
    union all
    -- past renters returned lately or back on the site
    select 'previous', 7, greatest(least(lb.return_at, now()), ls.last_seen_at), r.id, null, null, null, null, null, lb.vehicle_id, lb.booking_number,
           'Last rental ' || to_char(lb.return_at at time zone 'America/Toronto', 'Mon FMDD, YYYY'), r.id::text
      from renters r
      join lateral (select b.vehicle_id, b.booking_number, b.return_at from bookings b where b.renter_id = r.id and b.status in ('returned', 'closed')
                     and b.booking_type <> 'owner' order by b.return_at desc limit 1) lb on true
      left join lateral (select s.last_seen_at from visitor_sessions s where s.renter_id = r.id order by s.last_seen_at desc limit 1) ls on true
     where r.id in (select b.renter_id from bookings b where b.status in ('returned', 'closed') and b.return_at > v_since and b.return_at <= now()
                    union select s.renter_id from visitor_sessions s where s.renter_id is not null and s.last_seen_at > v_since)
    union all
    -- on the site now
    select 'session', 8, s.last_seen_at, s.renter_id, s.visitor_id, s.id, s.known_name, s.known_email, null, null, null,
           coalesce('On ' || nullif(s.current_path, ''), 'On the site'), s.id::text
      from visitor_sessions s
     where s.last_seen_at > now() - v_live and s.ended_at is null and s.exclude_reason is null
  ),
  -- one person: the renter when known (directly or through the browser's visits), else the browser, else the record
  c1 as (
    select c0.*, coalesce(c0.renter_id, vr.renter_id) as who_renter
      from c0 left join lateral (select s.renter_id from visitor_sessions s where c0.renter_id is null and c0.visitor_id is not null
                                   and s.visitor_id = c0.visitor_id and s.renter_id is not null order by s.started_at desc limit 1) vr on true
  ),
  c2 as (select c1.*, coalesce('r:' || c1.who_renter::text, 'v:' || c1.visitor_id::text, c1.type || ':' || c1.ref) as k from c1),
  c3 as (select * from c2 where v_who is null or c2.who_renter = any (v_who) or c2.visitor_id = any (v_who)),
  -- a time ahead (a booking made for later) counts as now
  g as (select k, array_agg(distinct type) as types, max(least(at, now())) as last_at from c3 group by k),
  d0 as (select distinct on (c3.k) c3.* from c3 order by c3.k, c3.rank, c3.at desc),
  -- the cap: current first, then the newest
  d as (select d0.*, g.types, g.last_at from d0 join g using (k) order by case d0.rank when 8 then 4 else d0.rank end, g.last_at desc limit v_cap),
  e as (
    select d.*, s.id as s_id, s.visitor_id as s_visitor, s.last_seen_at as s_seen, s.started_at as s_started, s.ended_at as s_ended,
           s.page_views, s.duration_s, s.cars_viewed, s.visit_number, s.score as s_score, s.score_reasons, s.current_vehicle_id, s.current_path,
           s.city as s_city, s.device, s.known_name as s_name, s.from_ad,
           geo.geo_lat, geo.geo_lng, r.legal_name as r_name, r.email as r_email, r.mobile as r_phone, r.city as r_city
      from d
      left join lateral (select x.* from (
          (select s1.* from visitor_sessions s1 where d.session_id is not null and s1.id = d.session_id)
          union all
          (select s2.* from visitor_sessions s2 where d.visitor_id is not null and s2.visitor_id = d.visitor_id and s2.started_at > v_since order by s2.started_at desc limit 1)
          union all
          (select s3.* from visitor_sessions s3 where d.who_renter is not null and s3.renter_id = d.who_renter and s3.last_seen_at > v_since order by s3.last_seen_at desc limit 1)
        ) x order by x.last_seen_at desc limit 1) s on true
      left join lateral (select y.geo_lat, y.geo_lng from (
          (select s4.geo_lat, s4.geo_lng, s4.last_seen_at from visitor_sessions s4 where s4.visitor_id = coalesce(s.visitor_id, d.visitor_id) and s4.geo_lat is not null
             order by s4.last_seen_at desc limit 1)
          union all
          (select s5.geo_lat, s5.geo_lng, s5.last_seen_at from visitor_sessions s5 where d.who_renter is not null and s5.renter_id = d.who_renter and s5.geo_lat is not null
             order by s5.last_seen_at desc limit 1)
        ) y order by y.last_seen_at desc limit 1) geo on true
      left join renters r on r.id = d.who_renter
  ),
  -- a city's centre for the pins with no recorded position: the renter's home city, else the visit's city (Ontario first)
  names as (select distinct lower(btrim(n)) as n from e cross join lateral (values (e.r_city), (e.s_city)) v(n)
             where e.geo_lat is null and nullif(btrim(n), '') is not null),
  city as (select distinct on (names.n) names.n, round(p.lat::numeric, 5)::float8 as lat, round(p.lng::numeric, 5)::float8 as lng
             from names join places p on lower(p.name) = names.n and p.kind = 5 and p.country = 'CA' and p.lat is not null
             order by names.n, (p.region_id = (select id from place_regions where code = 'CA-ON')) desc nulls last, p.population desc nulls last),
  pins as (
    select e.*, coalesce(e.vehicle_id, e.current_vehicle_id, e.cars_viewed[cardinality(e.cars_viewed)]) as car_id,
           case when e.geo_lat is not null then 'visit' when hc.n is not null then 'home_city' when vc.n is not null then 'visit_city' end as precision,
           coalesce(e.geo_lat::float8, hc.lat, vc.lat) as lat, coalesce(e.geo_lng::float8, hc.lng, vc.lng) as lng,
           (select count(*) from bookings b where e.who_renter is not null and b.renter_id = e.who_renter and b.status in ('returned', 'closed') and b.booking_type <> 'owner') as past,
           (select jsonb_build_object('played', true, 'claimed', bool_or(gp.claimed_at is not null)) from game_plays gp
             where coalesce(e.s_visitor, e.visitor_id) is not null and gp.visitor_id = coalesce(e.s_visitor, e.visitor_id) and gp.created_at > v_since having count(*) > 0) as game
      from e
      left join city hc on e.geo_lat is null and hc.n = lower(btrim(e.r_city))
      left join city vc on e.geo_lat is null and hc.n is null and vc.n = lower(btrim(e.s_city))
  ),
  cars as materialized (
    select v.id, v.car_code, app.vehicle_name(v.id) as name,
           (select rc.daily_rate_cents from rate_cards rc where rc.vehicle_id = v.id and rc.effective_from <= now() and (rc.effective_to is null or rc.effective_to > now())
             order by rc.effective_from desc limit 1) as daily_cents,
           app.live_map_car_photo(v.id) as photo
      from vehicles v
     where v.id in (select car_id from pins where car_id is not null)
  )
      select jsonb_build_object(
    'totals', coalesce((select jsonb_object_agg(type, n) from (select d0.type, count(*) as n from d0 group by d0.type) t), '{}'::jsonb),
    'pins', coalesce((select jsonb_agg(jsonb_build_object(
        'id', md5(pins.k), 'type', pins.type, 'types', pins.types, 'at', pins.last_at, 'detail', case when pins.type = 'game' then (select case when gc.id is not null then 'Claimed ' else 'Played ' end || coalesce(nullif(app.game_prize_label(g.prize), ''), replace(g.game, '_', ' '))
                                                                       from game_plays g left join game_claims gc on gc.play_id = g.id where g.id = pins.ref::uuid) else pins.detail end,
        'booking_number', pins.booking_number,
        'pickup_at', (select b.pickup_at from bookings b where pins.booking_number is not null and b.booking_number = pins.booking_number),
        'return_at', (select b.return_at from bookings b where pins.booking_number is not null and b.booking_number = pins.booking_number),
        'renter_id', pins.who_renter, 'session_id', pins.s_id,
        'name', coalesce(nullif(btrim(pins.r_name), ''), nullif(btrim(pins.name), ''), nullif(btrim(pins.s_name), '')),
        'email', coalesce(pins.r_email, pins.email), 'phone', coalesce(pins.r_phone, pins.phone),
        'city', coalesce(nullif(btrim(pins.s_city), ''), nullif(btrim(pins.r_city), '')),
        'lat', pins.lat, 'lng', pins.lng, 'precision', pins.precision,
        'online', pins.s_seen > now() - v_live and pins.s_ended is null,
        'device', pins.device, 'from_ad', coalesce(pins.from_ad, false),
        'facts', jsonb_build_object('pages', coalesce(pins.page_views, 0),
                   'seconds', coalesce(pins.duration_s, greatest(0, extract(epoch from pins.s_seen - pins.s_started))::integer, 0),
                   'cars', coalesce(cardinality(array(select distinct unnest(pins.cars_viewed))), 0), 'visit', coalesce(pins.visit_number, 0),
                   'past', pins.past, 'game', coalesce((pins.game ->> 'played')::boolean, false), 'claimed', coalesce((pins.game ->> 'claimed')::boolean, false),
                   'live_score', pins.s_score, 'reasons', coalesce(pins.score_reasons, '[]'::jsonb)),
        'car', (select jsonb_build_object('id', cars.id, 'code', cars.car_code, 'name', cars.name, 'daily_cents', cars.daily_cents, 'photo', cars.photo,
                         'how', case when pins.vehicle_id is not null then pins.type else 'viewed' end)
                  from cars where cars.id = pins.car_id))
        order by pins.rank, pins.last_at desc) from pins), '[]'::jsonb))
      into v_pins;
      v_out := v_out || v_pins;
    exception when others then
      v_failed := v_failed || 'pins'::text;
      raise log 'live map: the pins could not be read: %', sqlerrm;
    end;
  end if;

  -- ---------------------------------------------------------------- the fleet layer
  if v_part is null or v_part = 'fleet' then
    begin
      select coalesce((select jsonb_agg(jsonb_build_object('vehicle_id', vp.vehicle_id, 'code', vp.car_code, 'name', vp.name, 'lat', vp.lat, 'lng', vp.lon,
                         'heading', vp.heading, 'speed', vp.speed, 'status', vp.status, 'updated_at', vp.updated_at,
                         'photo', app.live_map_car_photo(vp.vehicle_id)) order by vp.car_code)
                       from app.vehicle_positions vp), '[]'::jsonb) into v_fleet;
      v_out := v_out || jsonb_build_object('fleet', v_fleet);
    exception when others then
      v_failed := v_failed || 'fleet'::text;
      raise log 'live map: the fleet layer could not be read: %', sqlerrm;
    end;
  end if;
  return v_out || jsonb_build_object('failed', to_jsonb(v_failed));
end $$;
