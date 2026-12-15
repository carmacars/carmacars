-- 7071 (REQ-908, owner Dec 7: "the visitor count for the week shouldn't be for Monday to Monday ... It should be for the
-- last 7 days"): the visitor pulse (5680) that owners, investors and every staff portal see counted "This week" from Monday,
-- so on a Monday it showed one day of visitors. this_week is now the unique visitors of the last 7 Toronto days (today
-- included) and last_week the 7 days before, with the same filters as the rest of the pulse (no bots, no staff, at most 60
-- page views a visit). The screens call it "Last 7 days". The week by week bars stay calendar weeks. No applied migration
-- is edited: the function is renamed and wrapped.

alter function app.visitor_pulse(uuid) rename to visitor_pulse_pre7071;

create function app.visitor_pulse(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_today date := app.today();
  v_first date := (select app.local_date(min(started_at)) from visitor_sessions);
  v_out jsonb := app.visitor_pulse_pre7071(p_user);   -- checks who may read it
begin
  return v_out || (
    with s as (
      select s.visitor_id, app.local_date(s.started_at) as day from visitor_sessions s
       where s.started_at >= ((v_today - 13)::timestamp at time zone 'America/Toronto') and s.exclude_reason is null and s.page_views <= 60
    )
    select jsonb_build_object(
      'this_week', (select count(distinct visitor_id) from s where day between v_today - 6 and v_today),
      'last_week', case when v_first is null or v_first > v_today - 13 then null
                        else (select count(distinct visitor_id) from s where day between v_today - 13 and v_today - 7) end,
      'week_rolling', true));
end $$;
comment on function app.visitor_pulse(uuid) is 'REQ-677 (5680) and REQ-908 (7071): the anonymous visitor pulse; this_week is the last 7 Toronto days, last_week the 7 days before.';
revoke all on function app.visitor_pulse(uuid), app.visitor_pulse_pre7071(uuid) from public, anon, authenticated;
grant execute on function app.visitor_pulse(uuid), app.visitor_pulse_pre7071(uuid) to service_role;
