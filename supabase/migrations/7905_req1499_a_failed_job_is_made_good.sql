-- REQ-1499 (the owner, Dec 31 2026): "Don't just fix it temporarily or for now. I want a permanent fix so that these things never happen
-- again."
-- Cause: the monthly fleet report copies every insured car into a list whose VIN could not be empty, and a car may be insured and known by
-- its plate only (vehicles_plate_or_vin). One such car failed the whole report, every hour of December 31. At midnight the job was no
-- longer due, so January's report was never made, and an hour later the site check said "No failed run in the last hour".
-- Now: the car is listed without its VIN and the To do names it; a report that failed on its day is made later; and a job whose last run
-- failed keeps the site check red until it has run well.

create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if (length(v) - length(replace(v, p_old, ''))) / length(p_old) <> 1 then raise exception '7905: % does not hold the text once: %', p_fn, left(p_old, 80); end if;
  execute replace(v, p_old, p_new);
end $$;

-- 1. A car with no VIN on file is still on the policy: the last line of this file (it locks the table)

-- 2. A report that failed on its own day is made at the next run, also in its month; and the To do names the cars to complete
select pg_temp.patch_fn('app.job_fleet_report_prepare(timestamptz)'::regprocedure,
$o$  if v_day <> v_prepare or app.local_hour(p_now) < 8 then return 'not_due'; end if;$o$,
$n$  if v_day <> v_prepare or app.local_hour(p_now) < 8 then
    -- 7905: the coming month goes first on its own day; on every other hour a report of this month that failed is made
    if not exists (select 1 from job_runs where job_name = 'fleet-report-prepare' and run_key = to_char(v_day, 'YYYY-MM') and status = 'failed') then return 'not_due'; end if;
    v_month := app.month_start(v_day);
  end if;$n$);
select pg_temp.patch_fn('app.job_fleet_report_prepare(timestamptz)'::regprocedure,
$o$    v_report := app.build_fleet_report(v_month);$o$,
$n$    select id into v_report from fleet_reports where report_month = v_month and status = 'sent';   -- 7905: made and sent by hand since
    if v_report is null then v_report := app.build_fleet_report(v_month); end if;
    update tasks t set detail = concat_ws(' ', nullif(t.detail, ''), m.words)   -- 7905
      from (select 'No VIN on file, add it before the report goes out: ' || string_agg(app.vehicle_name(f.vehicle_id), ', ' order by f.make, f.model) || '.' as words
              from fleet_report_vehicles f where f.fleet_report_id = v_report and f.vin is null and f.change <> 'removed') m
     where t.dedupe_key = 'fleet_report:' || to_char(v_month, 'YYYY-MM') and t.status in ('open', 'in_progress', 'waiting')
       and m.words is not null and position(m.words in coalesce(t.detail, '')) = 0;$n$);

-- 3. The site check "Scheduled jobs": also a job whose last run failed, for 35 days (a monthly job included), not only for an hour
select pg_temp.patch_fn('app.uptime_internal_pre3410(timestamptz)'::regprocedure,
$o$where status = 'failed' and coalesce(finished_at, started_at) > p_now - interval '1 hour';$o$,
$n$where status = 'failed' and (coalesce(finished_at, started_at) > p_now - interval '1 hour'
     or coalesce(finished_at, started_at) > p_now - interval '35 days'   -- 7905: not made good since
        and not exists (select 1 from job_runs n where n.job_name = job_runs.job_name and n.started_at > job_runs.started_at and n.status = 'succeeded')
        -- a person closed its To do: it was put right by hand
        and not exists (select 1 from tasks t join job_runs f on f.id = t.related_id where t.related_table = 'job_runs' and t.task_type = 'job_failed' and f.job_name = job_runs.job_name
                          and t.status = 'done' and t.completed_by is not null and t.completed_at >= coalesce(job_runs.finished_at, job_runs.started_at)));$n$);
select pg_temp.patch_fn('app.uptime_internal_pre3410(timestamptz)'::regprocedure, $o$'No failed run in the last hour'$o$, $n$'Every job ran well the last time'$n$);

-- 4. Reports that are not a fault of the site: a file the phone could not read (Safari leaves out the error's name), and a scanner that
-- posts a broken form to a page (every browser sends a whole one)
select pg_temp.patch_fn('app.client_error_kind(text, text)'::regprocedure, $o$|^notreadableerror\M)$o$, $n$|^notreadableerror\M|^the i/o read operation failed)$n$);
select pg_temp.patch_fn('public.server_error_log(jsonb)'::regprocedure, $o$|: aborted$)' then 'network' else$o$,
  $n$|: aborted$)' then 'network' when v_msg ~* '^POST render .*failed to parse body as formdata' then 'foreign' else$n$);
update client_errors set kind = 'foreign' where kind = 'crash' and message ilike 'the i/o read operation failed%'
   or kind = 'server' and message ~* '^POST render .*failed to parse body as formdata';

-- 5. The agents' round (every customer who waits, every open To do) took about 6 seconds, and the site's database role cuts a call at 8: when
-- the server was busy the round was cut off, queued nothing and logged an error (9 times from December 31 to January 1). Since 7901 it read
-- the transcript of every unknown caller of 3 days again for each open claim, in every round (1.5 seconds). Now each transcript is read once
-- a round against one list of claim numbers, and the round may take 30 seconds: PostgREST (12 and newer) gives a call the limit that its
-- function names.
select pg_temp.patch_fn('app.insurer_calls_sweep(timestamptz)'::regprocedure, $o$v_was date; n integer := 0;
begin$o$, $n$v_was date; n integer := 0; v_claims text[];
begin
  -- 7905: the digits of each open claim number, read once
  select coalesce(array_agg(distinct c.d), '{}') into v_claims
    from (select regexp_replace(o.insurer_claim_number, '\D', '', 'g') as d from app.insurer_open_claims(p_now) o) c where length(c.d) >= 7;$n$);
select pg_temp.patch_fn('app.insurer_calls_sweep(timestamptz)'::regprocedure,
$o$exists (select 1 from app.insurer_open_claims(p_now) o where length(regexp_replace(coalesce(o.insurer_claim_number, ''), '\D', '', 'g')) >= 7
                                    and position(regexp_replace(o.insurer_claim_number, '\D', '', 'g') in regexp_replace(app.call_side(a.transcript), '\D', '', 'g')) > 0))$o$,
$n$cardinality(v_claims) > 0
                      and exists (select 1 from (select regexp_replace(app.call_side(a.transcript), '\D', '', 'g') as said offset 0) c, unnest(v_claims) k(d) where position(k.d in c.said) > 0))$n$);
alter function public.server_agent_op(text, text, jsonb, text) set statement_timeout = '30s';

alter table fleet_report_vehicles alter column vin drop not null;   -- 1
