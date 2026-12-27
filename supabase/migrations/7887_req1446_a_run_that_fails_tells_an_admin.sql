-- REQ-1446 (7887): a release report run that fails tells an Admin, and every run's time is kept.
-- A timed-out run sends nothing (the call is undone), but one failure every 15 minutes never reached the error
-- spike alarm, so a job that stopped working showed itself to nobody.

alter table public.money_auto
  add column failed_runs integer not null default 0,
  add column last_ok_at timestamptz,
  add column last_run_ms integer;

-- the job says how each run ended: two failures in a row raise one To do, the next good run closes it
create function public.server_money_auto_run(p_ms integer, p_error text default null) returns void
  language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_n integer;
begin
  update money_auto set last_run_ms = p_ms, failed_runs = case when p_error is null then 0 else failed_runs + 1 end,
         last_ok_at = case when p_error is null then now() else last_ok_at end
   where id returning failed_runs into v_n;
  if p_error is null then
    update tasks set status = 'done', completed_at = now(), completion_note = 'The automatic release check ran again'
     where dedupe_key = 'money_auto_run' and status in ('open', 'in_progress', 'waiting');
  elsif v_n >= 2 and not exists (select 1 from tasks where dedupe_key = 'money_auto_run' and status in ('open', 'in_progress', 'waiting')) then
    perform app.raise_task(p_type => 'money_auto_held', p_title => 'The automatic release check is failing',
      p_detail => left(format('It failed %s times in a row, so nothing is being checked or sent. Last error: %s', v_n, p_error), 1000),
      p_dedupe => 'money_auto_run');
  end if;
end $$;
revoke all on function public.server_money_auto_run(integer, text) from public, anon, authenticated;
grant execute on function public.server_money_auto_run(integer, text) to service_role;

-- One item a call. Live calls took 6 to 7 seconds with a 3 second loop budget, against the database's 8 second limit:
-- 3 to 4 seconds came on top of the budget. With no budget a call is that overhead and one item. The job asks again
-- until the round is done, and the cursor carries an unfinished round to the next run.
alter table public.money_auto alter column plan_budget_ms set default 0;
update public.money_auto set plan_budget_ms = 0;
