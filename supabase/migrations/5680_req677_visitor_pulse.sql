-- 5680 (REQ-677, REQ-062; owner Nov 30 and Dec 1): "all owners should get a cool live visitor map ... investors should
-- actually see that as well ... visitor map and total amount of visitors day by day and week by week for all of the
-- different kinds of staff members, as well as the owners and investors, because it builds hype."
-- app.visitor_pulse: ONE read for Admin, every staff function, field staff, owners and investors, through the door
-- (door call pulse_read). It names no one: no name, email, phone, session or visitor id, no page, no car, no exact spot.
-- Places are cities (position rounded to 0.1 degree, about 10 km) with a count. Bots and staff are left out
-- (exclude_reason), and so is any live session that already looks like automation (more than 60 pages: the closing
-- rule app.visit_is_bot only runs when a visit ends, so a crawler stayed in "Live now" until then).
-- Orders are rentals confirmed in 24 hours at the renter's home city; the base is rounded to 0.1 degree. Totals are unique browsers per Toronto day: today, yesterday, this week (Monday on), last week, 14 days, 8 weeks.
create function app.visitor_pulse(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_today date := app.today();
  v_week date := date_trunc('week', app.today())::date;
  v_from date := v_week - 49;
  -- the same window as the Live map's "on the site now" (Program settings, 3 minutes by default)
  v_live interval := make_interval(mins => coalesce((select visitor_live_minutes from program_settings limit 1), 3));
  -- visits are kept 90 days by default: a day or week that starts before the oldest kept visit is unknown, not zero
  v_first date := (select app.local_date(min(started_at)) from visitor_sessions);
begin
  if not (app.user_is_admin(p_user) or app.user_is_staff(p_user) or app.user_is_field(p_user)
          or exists (select 1 from owners o where o.user_id = p_user)
          or exists (select 1 from investors i where i.user_id = p_user and i.status in ('active', 'exited'))) then
    raise exception 'Only Admin, staff, owners and investors see the visitor pulse' using errcode = '42501';
  end if;
  return (
    with s as (
      select s.visitor_id, s.last_seen_at, s.ended_at, s.city, s.geo_lat, s.geo_lng, app.local_date(s.started_at) as day
        from visitor_sessions s
       where s.started_at >= (v_from::timestamp at time zone 'America/Toronto') and s.exclude_reason is null and s.page_views <= 60
    ), live as (select * from s where last_seen_at > now() - v_live and ended_at is null),
    spots as (
      select round(geo_lat::numeric, 1) as lat, round(geo_lng::numeric, 1) as lng, (array_agg(city order by last_seen_at desc))[1] as city,
             count(distinct visitor_id) as n, count(distinct visitor_id) filter (where last_seen_at > now() - v_live and ended_at is null) as live
        from s where day >= v_today - 1 and geo_lat is not null and geo_lng is not null
       group by 1, 2 order by n desc limit 150
    ), orders as (
      -- Shopify's green dots: a rental confirmed in the last 24 hours, at the renter's home city (no name, no booking number)
      select round(c.lat::numeric, 1) as lat, round(c.lng::numeric, 1) as lng, c.name as city
        from bookings b join renters r on r.id = b.renter_id
        join lateral (select p.name, p.lat, p.lng from places p where lower(p.name) = lower(btrim(r.city)) and p.kind = 5 and p.country = 'CA' and p.lat is not null
                       order by (p.region_id = (select id from place_regions where code = 'CA-ON')) desc nulls last, p.population desc nulls last limit 1) c on true
       where b.confirmed_at > now() - interval '24 hours' and b.booking_type <> 'owner' and b.status not in ('cancelled', 'declined', 'expired')
       order by b.confirmed_at desc limit 40
    ), ev0 as (
      -- what just happened, anonymous: a lead (an enquiry), a request, a booking: the kind, the time and a city. No name, no number.
      select 'booking'::text as kind, b.confirmed_at as at, r.city as rcity, null::numeric as vlat, null::numeric as vlng, null::text as vcity
        from bookings b join renters r on r.id = b.renter_id
       where b.confirmed_at > now() - interval '24 hours' and b.booking_type <> 'owner' and b.status not in ('cancelled', 'declined', 'expired')
      union all
      select 'request', b.booked_at, r.city, null, null, null
        from bookings b join renters r on r.id = b.renter_id
       where b.status in ('requested', 'offered', 'tentative', 'pending_payment') and b.booked_at > now() - interval '24 hours' and b.booking_type <> 'owner'
      union all
      select 'lead', l.created_at, null, v.geo_lat, v.geo_lng, v.city
        from leads l
        left join lateral (select s.city, s.geo_lat, s.geo_lng from contact_captures x join visitor_sessions s on s.visitor_id = x.visitor_id
                            where x.lead_id = l.id and s.geo_lat is not null order by s.last_seen_at desc limit 1) v on true
       where l.created_at > now() - interval '24 hours' and l.status not in ('spam', 'closed') and l.kind not in ('turo_guest', 'insurer')
    ), events as (
      select e.kind, e.at, coalesce(c.name, e.vcity, e.rcity) as city, round(coalesce(c.lat, e.vlat)::numeric, 1) as lat, round(coalesce(c.lng, e.vlng)::numeric, 1) as lng
        from ev0 e
        left join lateral (select p.name, p.lat, p.lng from places p where lower(p.name) = lower(btrim(e.rcity)) and p.kind = 5 and p.country = 'CA' and p.lat is not null
                            order by (p.region_id = (select id from place_regions where code = 'CA-ON')) desc nulls last, p.population desc nulls last limit 1) c on true
       order by e.at desc limit 30
    ), days as (select day, count(distinct visitor_id) as n from s where day >= v_today - 13 group by 1),
    weeks as (select date_trunc('week', day)::date as week_of, count(distinct visitor_id) as n from s group by 1)
    select jsonb_build_object(
      'at', now(),
      'live_now', (select count(distinct visitor_id) from live),
      'today', coalesce((select n from days where day = v_today), 0),
      'yesterday', case when v_first is null or v_today - 1 <= v_first then null else coalesce((select n from days where day = v_today - 1), 0) end,
      'this_week', coalesce((select n from weeks where week_of = v_week), 0),
      'last_week', case when v_first is null or v_week - 7 < v_first then null else coalesce((select n from weeks where week_of = v_week - 7), 0) end,
      'days', (select coalesce(jsonb_agg(jsonb_build_object('day', g::date, 'n', case when v_first is null or g::date <= v_first then null else coalesce(d.n, 0) end) order by g), '[]'::jsonb)
                 from generate_series(v_today - 13, v_today, interval '1 day') g left join days d on d.day = g::date),
      'weeks', (select coalesce(jsonb_agg(jsonb_build_object('week_of', g::date, 'n', case when v_first is null or g::date < v_first then null else coalesce(w.n, 0) end) order by g), '[]'::jsonb)
                  from generate_series(v_week - 49, v_week, interval '7 days') g left join weeks w on w.week_of = g::date),
      'requests_today', (select count(*) from bookings b where b.booked_at >= app.local_midnight(v_today) and b.booking_type <> 'owner' and not b.is_placeholder),
      'bookings_today', (select count(*) from bookings b where b.confirmed_at >= app.local_midnight(v_today) and b.booking_type <> 'owner'),
      'events', (select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'at', at, 'city', city, 'lat', lat, 'lng', lng) order by at desc), '[]'::jsonb) from events),
      'orders', (select coalesce(jsonb_agg(jsonb_build_object('lat', lat, 'lng', lng, 'city', city)), '[]'::jsonb) from orders),
      'hq', (select jsonb_build_object('lat', round((o ->> 'lat')::numeric, 1), 'lng', round((o ->> 'lng')::numeric, 1)) from (select app.delivery_origin() o) x where o is not null),
      'places', (select coalesce(jsonb_agg(jsonb_build_object('lat', lat, 'lng', lng, 'city', city, 'n', n, 'live', live) order by n desc), '[]'::jsonb) from spots),
      'note', 'Unique browsers per Toronto day. Bots, crawlers and staff are left out. Places are cities, no one is named.')
  );
end $$;
comment on function app.visitor_pulse(uuid) is '5680 (REQ-677): anonymous visitor map and totals for Admin, staff, owners and investors. No personal data.';
revoke all on function app.visitor_pulse(uuid) from public, anon, authenticated;
grant execute on function app.visitor_pulse(uuid) to service_role;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5680;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_call = 'pulse_read' and p_name = 'visitor_pulse' then
    perform app.door_begin(p_user, p_aal);
    return app.visitor_pulse(p_user);
  end if;
  return app.door_pre5680(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre5680(uuid, text, text, text, jsonb)'::regprocedure);
revoke all on function app.door_pre5680(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function app.door_pre5680(uuid, text, text, text, jsonb) to service_role;
