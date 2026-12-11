-- REQ-908 (owner Dec 7: "the visitor count for the week shouldn't be Monday to Monday ... it should be for the last 7 days,
-- and for the month the last 30 days"): app.visitor_weeks (5211) now also returns last_7_days and last_30_days, counted back
-- from today (Toronto days, today included), so a Monday never looks like a week with one day of visitors. The calendar weeks
-- stay for the week by week trend, with the running week marked in_progress. No applied migration is edited: the function is
-- renamed and wrapped.

create function app.visitor_rolling(p_days integer) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('days', p_days, 'from', app.today() - (p_days - 1), 'to', app.today(),
    'visits', coalesce(sum(d.visits), 0), 'new_visits', coalesce(sum(d.new_visits), 0), 'returning_visits', coalesce(sum(d.returning_visits), 0),
    'unique_browsers', case when (select app.local_date(min(started_at)) from visitor_sessions) > app.today() - (p_days - 1) then null
                         else (select count(distinct s.visitor_id) from visitor_sessions s where s.exclude_reason is null
                                 and s.started_at >= ((app.today() - (p_days - 1))::timestamp at time zone 'America/Toronto')) end,
    'page_views', coalesce(sum(d.page_views), 0), 'signups', coalesce(sum(d.signups), 0), 'requests', coalesce(sum(d.requests), 0),
    'bookings', coalesce(sum(d.bookings), 0), 'contacts', coalesce(sum(d.contacts), 0))
    from visitor_daily d where d.day between app.today() - (p_days - 1) and app.today()
$$;
revoke all on function app.visitor_rolling(integer) from public, anon, authenticated;
grant execute on function app.visitor_rolling(integer) to service_role;

alter function app.visitor_weeks(uuid, jsonb) rename to visitor_weeks_pre6430;
create function app.visitor_weeks(p_by uuid, p jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  return app.visitor_weeks_pre6430(p_by, p) || jsonb_build_object('last_7_days', app.visitor_rolling(7), 'last_30_days', app.visitor_rolling(30),
    'rolling_note', 'last_7_days and last_30_days count back from today (Toronto days, today included); quote these for "this week" and "this month". The weeks list is calendar weeks (Monday to Sunday), the running one is marked in_progress and is not a full week.');
end $$;
comment on function app.visitor_weeks(uuid, jsonb) is 'R51 (5211, REQ-140) and REQ-908 (6430): the site''s visitors week by week plus the last 7 and 30 days, for the connector, read only, Admin only.';
revoke all on function app.visitor_weeks(uuid, jsonb), app.visitor_weeks_pre6430(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.visitor_weeks(uuid, jsonb), app.visitor_weeks_pre6430(uuid, jsonb) to service_role;
