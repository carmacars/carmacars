-- REQ-1305: who is on the site at this moment, for the Live map: one small read (live_map {part: now}) instead of the whole map.
-- The whole map (people, leads, bookings, scores, cars; 1080, 6673) is kept 20 seconds by the site and asked every 30, so a visitor's
-- step showed up to a minute later. This one reads only the open visits (visitor_sessions_seen_idx), so it can be asked every few seconds.
-- It shows nothing the pins did not already show (6673): the page, the name when known, the city, the position rounded to about 1 km.
-- `mark` moves when a form, a lead or a booking came in: the map then reads the rest at once. Each is kept apart: one date ahead of
-- the clock must not hide the others.
create or replace function app.live_map_now() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp set jit = off as $$
  with s as (
    select v.*, coalesce(v.renter_id, (select x.renter_id from visitor_sessions x where x.visitor_id = v.visitor_id and x.renter_id is not null order by x.started_at desc limit 1)) as who_renter
      from visitor_sessions v
     where v.last_seen_at > now() - make_interval(mins => (app.settings()).visitor_live_minutes) and v.ended_at is null and v.exclude_reason is null),
  -- one person: the renter when known, else the browser (the same id as their pin); their latest visit
  d as (select distinct on (k) q.* from (select s.*, md5(coalesce('r:' || s.who_renter::text, 'v:' || s.visitor_id::text)) as k from s) q order by k, q.last_seen_at desc)
  select jsonb_build_object('at', now(),
    'mark', concat_ws(' ', extract(epoch from (select max(created_at) from leads)), extract(epoch from (select max(booked_at) from bookings)),
      extract(epoch from (select max(confirmed_at) from bookings where confirmed_at is not null)), extract(epoch from (select max(last_at) from contact_captures))),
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
grant execute on function app.live_map_now() to service_role;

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

-- The Visitors page waited 3.4 s for the Live now list with 240 people on the site: each inner query was read twice by the query
-- around it, so every visitor was worked out four times. Same answer, worked out once.
CREATE OR REPLACE FUNCTION app.visitor_session_row(s visitor_sessions)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'app', 'pg_temp'
AS $$
  with x as materialized (select app.visitor_session_row_pre0190(s) as r, app.visitor_label(s.visitor_id) as l)
  select r || jsonb_build_object('label', l, 'known', coalesce((r ->> 'known')::boolean, false) or l is not null)
    from x
$$
;
CREATE OR REPLACE FUNCTION app.visitor_session_row_pre0090(s visitor_sessions)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'app', 'pg_temp'
AS $$
  with sig as materialized (select app.visitor_signals_all(s) as j)
  select jsonb_build_object('id', s.id, 'visitor_id', s.visitor_id, 'who', app.visitor_who(s), 'known', s.renter_id is not null or s.known_email is not null,
    'renter_id', s.renter_id, 'email', s.known_email, 'identified_by', s.identified_by, 'consent', s.consent,
    'city', s.city, 'region', s.region, 'device', s.device, 'referrer', s.referrer, 'utm_source', s.utm ->> 'source', 'utm_campaign', s.utm ->> 'campaign',
    'utm_medium', s.utm ->> 'medium', 'from_ad', s.from_ad, 'landing', app.path_label(s.landing_path),
    'started_at', s.started_at, 'last_seen_at', s.last_seen_at, 'page_views', s.page_views, 'visit_number', s.visit_number,
    'current_path', s.current_path, 'current_page', app.path_label(s.current_path),
    'car', case when s.current_vehicle_id is not null then app.vehicle_name(s.current_vehicle_id) end, 'vehicle_id', s.current_vehicle_id,
    'booking_number', (select b.booking_number from bookings b where b.id = s.current_booking_id),
    'cars_viewed', cardinality(s.cars_viewed),
    'signals', sig.j,
    'score', s.score, 'band', app.visitor_band(s.score), 'reasons', s.score_reasons, 'hot_at', s.hot_at, 'audience', s.audience,
    'suggested', (select x from jsonb_array_elements(sig.j) x where x ->> 'action' <> 'none' and (x ->> 'message' <> '' or x ->> 'action' in ('discount', 'assign'))
                   order by (x ->> 'weight')::integer desc limit 1),
    'others_on_car', case when s.current_vehicle_id is not null then (select count(*) from visitor_sessions o where o.current_vehicle_id = s.current_vehicle_id and o.id <> s.id
                       and o.last_seen_at > now() - make_interval(mins => (app.settings()).visitor_live_minutes) and o.ended_at is null) end,
    'assigned', case when s.assigned_to is not null then jsonb_build_object('id', s.assigned_to, 'name', (select u.full_name from users u where u.id = s.assigned_to), 'at', s.assigned_at) end,
    'last_action', (select jsonb_build_object('action', va.action, 'at', va.at, 'by', split_part(u.full_name, ' ', 1)) from visitor_actions va join users u on u.id = va.by_user
                     where va.visitor_id = s.visitor_id and va.at > now() - interval '24 hours' order by va.at desc limit 1),
    'chat', (select jsonb_build_object('id', c.id, 'number', c.number, 'status', c.status) from chat_conversations c
              where c.visitor_id = s.visitor_id and c.status <> 'closed' order by c.created_at desc limit 1))
  from sig
$$
;
