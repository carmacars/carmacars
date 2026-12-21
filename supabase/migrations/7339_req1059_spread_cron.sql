-- REQ-1059 (Dec 21): the scheduled jobs no longer all start on the same minute.
-- 36 of the jobs ran on '*/5', '*/10', '*/15' or '*/30', so at :00, :15, :30 and :45 about 37 jobs started together
-- (8 cores): carmacars-townhall took 13.4 s, staff-alerts 6.1 s, and a public place page read waiting behind them ran
-- past the visitor's 5 s limit (Dec 21 00:00:05 UTC, "canceling statement due to statement timeout"). Over 14 days the
-- server errors in the first 30 s of a whole hour were 15 to 27 per hour of the day.
-- Each such job now starts 1 to 4 minutes into its period (the same minute every time, from its name), so every job still
-- runs once per period and inside the first five minutes of it (the jobs that read the clock check windows of 5 minutes or
-- more from the start of the period: job_uptime, job_listing_cache, server_jobs_due). Minute 0 is left to the
-- every-minute jobs and the website's own five-minute tick.

create or replace function app.cron_spread(p_name text, p_schedule text) returns text
language sql immutable set search_path = app, pg_temp as $$
  select case when m is null or m[1]::int < 2 then p_schedule
              else (1 + abs(hashtext(p_name)::bigint) % (least(m[1]::int, 5) - 1))::text || '-59/' || m[1] || ' * * * *' end
    from (select regexp_match(p_schedule, '^\*/([0-9]+) \* \* \* \*$') as m) x
$$;

-- run by this migration and by the deploy after every migration (scripts/deploy/supabase.sh migrate), so a later migration
-- that schedules a job on '*/5' is spread too. Without pg_cron (the test database) it does nothing.
create or replace function app.spread_cron_schedules() returns integer
language plpgsql security definer set search_path = app, pg_temp as $$
declare r record; n integer := 0;
begin
  if to_regprocedure('cron.alter_job(bigint,text,text,text,text,boolean)') is null then return 0; end if;
  for r in execute $q$select jobid, jobname, schedule from cron.job where active and jobname like 'carmacars-%'$q$ loop
    if app.cron_spread(r.jobname, r.schedule) <> r.schedule then
      execute 'select cron.alter_job($1, schedule := $2)' using r.jobid, app.cron_spread(r.jobname, r.schedule);
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke all on function app.spread_cron_schedules() from public;
revoke all on function app.cron_spread(text, text) from public;
grant execute on function app.spread_cron_schedules(), app.cron_spread(text, text) to service_role;

select app.spread_cron_schedules();
