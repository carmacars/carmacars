-- 5760: weekly conversion funnel (REQ-659; queue section 158). SCHEMA_MARKER is set centrally at merge.
-- No applied migration is edited.
--   1. app.funnel_weekly(p_by, p): one row per week (Monday, Toronto time), newest first, in two parts.
--      Visits (visitor_sessions, bots and staff left out): visits, 2+ pages, a car looked at, a price shown, the request
--      form started, a request sent, a booking made. Visit steps that come from events (price shown, form started) are
--      only known while visitor_events are kept; older weeks show null for them rather than a wrong zero.
--      Requests (bookings made that week, test renters left out): requests, offers sent, offers approved, booked (confirmed
--      or later), lost (declined or expired), and still open.
--   2. Door: admin_read and va_read funnel_weekly for Admins, customer service and Sales (the figures hold no contact
--      details). p.weeks: 1 to 52, 12 by default.
set local check_function_bodies = off;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

create or replace function app.funnel_weekly(p_by uuid, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_weeks integer := least(52, greatest(1, coalesce(nullif(p ->> 'weeks', '')::integer, 12)));
  v_start date := (date_trunc('week', (now() at time zone 'America/Toronto')) - make_interval(weeks => v_weeks - 1))::date;
  v_from timestamptz := app.local_midnight(v_start);
  v_keep timestamptz := now() - make_interval(days => (app.settings()).visitor_events_keep_days);
  v_out jsonb;
begin
  perform app.assert_live_staff(p_by);
  with wk as (
    select g::date as week_of,
           app.local_midnight(g::date) as t0,
           app.local_midnight(g::date + 7) as t1
      from generate_series(v_start, (date_trunc('week', (now() at time zone 'America/Toronto')))::date, interval '7 days') g
  ),
  sess as (
    select s.id, s.started_at, s.page_views, cardinality(s.cars_viewed) > 0 as car, 'request' = any (s.conversions) as req, 'booking' = any (s.conversions) as bk,
           exists (select 1 from visitor_events e where e.session_id = s.id and e.kind = 'quote_seen') as quote,
           exists (select 1 from visitor_events e where e.session_id = s.id and e.kind in ('request_started', 'request_step', 'request_submitted')) as started
      from visitor_sessions s
     where s.started_at >= v_from and s.exclude_reason is null
  ),
  vis as (
    select w.week_of,
           count(*) as visits,
           count(*) filter (where s.page_views >= 2) as pages2,
           count(*) filter (where s.car) as car,
           case when w.t0 >= v_keep then count(*) filter (where s.quote) end as quote,
           case when w.t0 >= v_keep then count(*) filter (where s.started or s.req) end as started,
           count(*) filter (where s.req) as request,
           count(*) filter (where s.bk) as booking
      from wk w join sess s on s.started_at >= w.t0 and s.started_at < w.t1
     group by w.week_of, w.t0
  ),
  bk as (
    select b.id, b.created_at, b.status::text as status,
           exists (select 1 from booking_offers o where o.booking_id = b.id) as offered,
           exists (select 1 from booking_offers o where o.booking_id = b.id and o.status = 'approved')
             or b.status::text in ('pending_payment', 'confirmed', 'on_rent', 'returned', 'closed') as approved
      from bookings b
     where b.created_at >= v_from and b.status::text <> 'tentative' and not app.booking_is_test(b.id)
  ),
  req as (
    select w.week_of,
           count(*) as requests,
           count(*) filter (where b.offered or b.approved) as offered,
           count(*) filter (where b.approved) as approved,
           count(*) filter (where b.status in ('confirmed', 'on_rent', 'returned', 'closed')) as booked,
           count(*) filter (where b.status in ('declined', 'expired', 'cancelled', 'no_show')) as lost,
           count(*) filter (where b.status in ('requested', 'offered', 'pending_payment')) as open
      from wk w join bk b on b.created_at >= w.t0 and b.created_at < w.t1
     group by w.week_of
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'week_of', w.week_of, 'in_progress', w.t1 > now(),
           'visits', coalesce(v.visits, 0), 'pages2', coalesce(v.pages2, 0), 'car', coalesce(v.car, 0), 'quote', case when w.t0 >= v_keep then coalesce(v.quote, 0) end, 'started', case when w.t0 >= v_keep then coalesce(v.started, 0) end,
           'sent', coalesce(v.request, 0), 'made_booking', coalesce(v.booking, 0),
           'requests', coalesce(r.requests, 0), 'offered', coalesce(r.offered, 0), 'approved', coalesce(r.approved, 0),
           'booked', coalesce(r.booked, 0), 'lost', coalesce(r.lost, 0), 'open', coalesce(r.open, 0)) order by w.week_of desc), '[]'::jsonb)
    into v_out
    from wk w left join vis v on v.week_of = w.week_of left join req r on r.week_of = w.week_of;
  return jsonb_build_object('weeks', v_out, 'events_kept_since', v_keep);
end $$;

-- ================================================================ 2. the door
alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5760;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_name = 'funnel_weekly' and p_call in ('admin_read', 'va_read') then
    if p_call = 'va_read' and coalesce(p ->> '_va', '') <> '' then perform set_config('app.va_active', p ->> '_va', true); end if;
    perform app.door_begin(p_user, p_aal);
    return app.funnel_weekly(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
  return app.door_pre5760(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre5760(uuid, text, text, text, jsonb)'::regprocedure);

revoke all on function app.funnel_weekly(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.funnel_weekly(uuid, jsonb) to service_role;
