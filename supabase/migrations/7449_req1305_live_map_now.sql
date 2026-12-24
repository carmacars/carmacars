-- REQ-1305: who is on the site at this moment, for the Live map: one small read (live_map {part: now}) instead of the whole map.
-- The whole map (people, leads, bookings, scores, cars; 1080, 6673) is kept 20 seconds by the site and asked every 30, so a visitor's
-- step showed up to a minute later. This one reads only the open visits (visitor_sessions_seen_idx), so it can be asked every few seconds.
-- It shows nothing the pins did not already show (6673): the page, the name when known, the city, the position rounded to about 1 km.
-- `mark` moves when a form, a lead or a booking came in: the map then reads the rest at once.
create or replace function app.live_map_now() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp set jit = off as $$
  with s as (
    select v.*, coalesce(v.renter_id, (select x.renter_id from visitor_sessions x where x.visitor_id = v.visitor_id and x.renter_id is not null order by x.started_at desc limit 1)) as who_renter
      from visitor_sessions v
     where v.last_seen_at > now() - make_interval(mins => (app.settings()).visitor_live_minutes) and v.ended_at is null and v.exclude_reason is null),
  -- one person: the renter when known, else the browser (the same id as their pin); their latest visit
  d as (select distinct on (k) q.* from (select s.*, md5(coalesce('r:' || s.who_renter::text, 'v:' || s.visitor_id::text)) as k from s) q order by k, q.last_seen_at desc)
  select jsonb_build_object('at', now(),
    'mark', extract(epoch from greatest((select max(created_at) from leads), (select max(booked_at) from bookings), (select max(confirmed_at) from bookings where confirmed_at is not null),
                                        (select max(last_at) from contact_captures)))::text,
    'now', coalesce((select jsonb_agg(jsonb_build_object('id', d.k, 'session_id', d.id, 'renter_id', d.who_renter,
        'name', coalesce(nullif(btrim(r.legal_name), ''), nullif(btrim(d.known_name), '')), 'at', d.last_seen_at, 'path', nullif(d.current_path, ''), 'city', nullif(btrim(d.city), ''),
        'lat', geo.geo_lat::float8, 'lng', geo.geo_lng::float8, 'device', d.device, 'pages', d.page_views,
        'seconds', greatest(0, extract(epoch from d.last_seen_at - d.started_at))::integer) order by d.last_seen_at desc)
      from d
      left join renters r on r.id = d.who_renter
      left join lateral (select g.geo_lat, g.geo_lng from visitor_sessions g where g.visitor_id = d.visitor_id and g.geo_lat is not null order by g.last_seen_at desc limit 1) geo on true), '[]'::jsonb))
$$;
comment on function app.live_map_now() is '7449 (REQ-1305): the open visits only, for the Live map''s frequent read. Called by app.live_map after its Admin or staff check.';
revoke all on function app.live_map_now() from public, anon, authenticated;

-- 1506's, with the light read in front (the same Admin check as the rest of the map)
create or replace function app.live_map(p_by uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp set jit = off as $$
declare v jsonb;
begin
  if p ->> 'part' = 'now' then
    perform app.assert_admin(p_by);
    return app.live_map_now();
  end if;
  v := app.live_map_pre1506(p_by, p);
  if v is null or not (v ? 'pins') then return v; end if;
  return jsonb_set(v, '{pins}', coalesce((select jsonb_agg(t.x || coalesce((select jsonb_build_object('intent', jsonb_build_object('score', s.score, 'label', s.label, 'signals', s.signals))
                                                                               from intent_scores s where s.subject_kind = 'renter' and s.subject_id = nullif(t.x ->> 'renter_id', '')::uuid), '{}'::jsonb) order by t.n)
                                           from jsonb_array_elements(v -> 'pins') with ordinality t(x, n)), '[]'::jsonb));
end $$;

-- the staff map (customer service and Sales): the light read has no money and no cars to leave out
create or replace function app.staff_live_map(p_by uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp set jit = off as $$
declare v jsonb;
begin
  perform app.assert_live_staff(p_by);
  perform app.staff_view(p_by);
  v := app.live_map(p_by, coalesce(p, '{}'::jsonb));
  perform app.staff_view(null);
  if app.user_is_admin(p_by) or p ->> 'part' = 'now' then return v; end if;
  return v || jsonb_build_object('fleet', '[]'::jsonb, 'tracker_demo', false,
    'kpi', coalesce(v -> 'kpi', '{}'::jsonb) || jsonb_build_object('collected_month_cents', null));
end $$;
