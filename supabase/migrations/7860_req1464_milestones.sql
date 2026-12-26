-- 7860 (REQ-1464): Admin is told when the number of visitors on the site at once, or of requests in one day, reaches a
-- milestone. Each step is told once a day; a count that jumps past several steps is told once, at the highest one.
-- The counts are the visitor pulse's own (5680): people on the site now, and requests made today in Toronto.
create table public.milestone_hits (
  metric text not null check (metric in ('live', 'requests')),
  day    date not null,
  step   integer not null check (step > 0),
  at     timestamptz not null default now(),
  primary key (metric, day, step)
);
alter table public.milestone_hits enable row level security;
create policy admin_all on public.milestone_hits for all to authenticated using (app.is_admin()) with check (app.is_admin());
revoke all on public.milestone_hits from public, anon, authenticated;
grant all on public.milestone_hits to service_role;
comment on table public.milestone_hits is 'Milestones already told (7860). Written by app.job_milestones only.';

insert into public.staff_alert_rules (rule, label, grp, who, tier, topic, enabled, wired, fixed, hint, sort, pref_type) values
  ('win_visitors_live', 'Milestone: visitors on the site at once', 'Wins', '{admin}', 'normal', 'visitors', true, true, false, '7860: 10, 25, 50, 100 and up, each once a day.', 132, 'staff_system'),
  ('win_requests_day', 'Milestone: requests in one day', 'Wins', '{admin}', 'normal', 'requests', true, true, false, '7860: 10, 25, 50, 100 and up, each once a day.', 133, 'staff_system')
on conflict (rule) do nothing;

create function app.counts_now(p_now timestamptz default now()) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object(
    'live_now', (select count(distinct s.visitor_id) from visitor_sessions s
                  where s.exclude_reason is null and s.page_views <= 60 and s.ended_at is null and s.started_at >= p_now - interval '1 day'
                    and s.last_seen_at > p_now - make_interval(mins => coalesce((select visitor_live_minutes from program_settings limit 1), 3))
                    and s.last_seen_at <= p_now + interval '1 minute'),
    'requests_today', (select count(*) from bookings b where b.booked_at >= app.local_midnight(app.local_date(p_now)) and b.booked_at <= p_now
                        and b.booking_type <> 'owner' and not coalesce(b.is_placeholder, false) and not coalesce(app.booking_is_test(b.id), false)));
$$;

create function app.job_milestones(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_counts jsonb := app.counts_now(p_now);
  v_day date := app.local_date(p_now);
  r record;
  v_step integer;
  n integer := 0;
begin
  for r in select * from (values
      ('live', 'win_visitors_live', (v_counts ->> 'live_now')::integer, '%s visitors on the site at once', '%s people are on the site now.', '/admin/visitors'),
      ('requests', 'win_requests_day', (v_counts ->> 'requests_today')::integer, '%s requests in one day', '%s requests so far today.', '/admin/requests')
    ) x(metric, rule, total, title, body, path) loop
    select max(s) into v_step from unnest(array[10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000]) s where s <= r.total;
    continue when v_step is null or exists (select 1 from milestone_hits h where h.metric = r.metric and h.day = v_day and h.step >= v_step);
    insert into milestone_hits (metric, day, step, at) values (r.metric, v_day, v_step, p_now) on conflict do nothing;
    if app.staff_alert(r.rule, 'brief', null, v_day || ':' || v_step, 'Milestone: ' || format(r.title, v_step), format(r.body, r.total),
         jsonb_build_object('path_admin', r.path)) is not null then n := n + 1; end if;
  end loop;
  delete from milestone_hits where day < v_day - 400;
  return n;
end $$;

-- The two counts for the website's signed counts feed (/api/feeds/counts). Numbers only.
create function public.business_counts() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$ select app.counts_now(now()) $$;

revoke all on function app.counts_now(timestamptz), app.job_milestones(timestamptz), public.business_counts() from public, anon, authenticated;
grant execute on function app.counts_now(timestamptz), app.job_milestones(timestamptz), public.business_counts() to service_role;

do $$
begin
  if to_regclass('cron.job') is not null then
    perform cron.schedule('carmacars-milestones', '* * * * *', $q$select app.job_milestones()$q$);
  end if;
end $$;
