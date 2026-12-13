-- 6771 (REQ-1059, Dec 13): the self-heal job (carmacars-heal, every minute) took 5 to 13 s on every run, all of it in the
-- pg_cron part of app.heal_signals_pre5101: for each of the 125 jobs it scanned the whole run history twice (no index on
-- cron.job_run_details, 156,042 rows; 1.13 million buffer reads, 9.3 s in EXPLAIN ANALYZE live). Two of the three
-- "Database call ... gave up: the database is busy" page errors of Dec 12-13 fell inside such a run. The history table
-- belongs to supabase_admin, so no index: the job now reads the last 24 hours once and finds each job's latest run and
-- its failures from that one read. The same incidents come out (a latest run older than 2 hours was never one).
-- SCHEMA_MARKER 6771. No applied migration is edited: the live function is patched.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '6771: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.heal_signals_pre5101(timestamptz)'::regprocedure,
  $o$        select j.jobname, j.command, d.return_message, d.start_time,
               (select count(*) from cron.job_run_details f where f.jobid = j.jobid and f.status = 'failed' and f.start_time > $1 - interval '24 hours') fails
          from cron.job j
          join lateral (select * from cron.job_run_details x where x.jobid = j.jobid and x.status in ('succeeded', 'failed') order by x.start_time desc limit 1) d on true
         where$o$,
  $n$        with recent as materialized (
               select x.jobid, x.status, x.return_message, x.start_time from cron.job_run_details x where x.start_time > $1 - interval '24 hours'),
             latest as (select distinct on (r.jobid) r.* from recent r where r.status in ('succeeded', 'failed') order by r.jobid, r.start_time desc),
             failed as (select r.jobid, count(*) n from recent r where r.status = 'failed' group by r.jobid)
        select j.jobname, j.command, d.return_message, d.start_time, coalesce(f.n, 0) fails
          from cron.job j
          join latest d on d.jobid = j.jobid
          left join failed f on f.jobid = j.jobid
         where$n$);
