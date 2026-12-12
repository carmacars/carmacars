-- 6511 (REQ-1015): a job that keeps failing raises one open To do and one email, not one per run.
-- Dec 12: offers-expire failed every 5 minutes (REQ-1013) and made an urgent Admin To do and an "Automatic task failed"
-- email each time. app.job_fail now opens a To do only when the same job has none open; the email goes out for a failed
-- run only when the same job has not failed in the last 6 hours (a job still failing after 6 hours reminds again).
-- Re-run safe: create or replace.
set local check_function_bodies = off;

create or replace function app.job_fail(p_run uuid, p_error text, p_summary jsonb default null) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  j job_runs;
begin
  update job_runs set status = 'failed', finished_at = now(), error = p_error, summary = p_summary
   where id = p_run returning * into j;
  if not exists (select 1 from tasks t join job_runs r on r.id = t.related_id
                  where t.related_table = 'job_runs' and t.task_type = 'job_failed'
                    and t.status in ('open', 'in_progress', 'waiting') and r.job_name = j.job_name) then
    insert into tasks (queue, task_type, title, detail, priority, related_table, related_id)
    values ('admin', 'job_failed', format('Scheduled job %s failed for %s', j.job_name, j.run_key), p_error,
            'urgent', 'job_runs', p_run);
  end if;
end $$;

create or replace function app.ntf_job_runs_after() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if new.status = 'failed' and old.status is distinct from 'failed'
     and not exists (select 1 from job_runs r where r.job_name = new.job_name and r.id <> new.id and r.status = 'failed'
                        and r.finished_at > coalesce(new.finished_at, now()) - interval '6 hours') then
    perform app.ntf_emit('staff_job_failed', 'job_run', new.id, app.today()::text, jsonb_build_object(
      'job_name', new.job_name, 'job_error', left(coalesce(new.error, 'No error text'), 500),
      'job_run_date', app.fmt_datetime(coalesce(new.finished_at, now())),
      'job_effect', format('The %s run for %s did not complete. It runs again on its next schedule, or an admin can run it now.', new.job_name, new.run_key),
      '_url', app.ntf_link('admin_jobs')));
  end if;
  return null;
end $$;
