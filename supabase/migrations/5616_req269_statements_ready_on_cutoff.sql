-- 5616: REQ-269. The owner (Nov 13, Dec 4 audit): "The car owners are really bugging me about the statements being given to
-- them ASAP." Rule added Dec 4: statements are ready for approval on the cutoff day; Admin is alerted about any still in
-- draft after a day.
-- Until now the draft job (0015) built the month's statements five days before the payout date, before the cutoff day (the
-- 7th) had ended, so an Admin approving on the 8th approved a statement without the last days. Two jobs:
--   1. app.job_statements_cutoff(now): on the cutoff day, from 22:00 Toronto time (the day's returns are in), builds the
--      statements of the month that ended and rebuilds the drafts, so they are ready for approval that day (an approved,
--      paid or void one is never touched); raises the Admin To do "Approve the owner statements" due that evening.
--   2. app.job_statements_draft_alert(now): from the day after the cutoff day, 08:00, until the payout date, an Admin To do
--      (urgent, one a month) when a statement of the month is still a draft, with how many.
-- Both are scheduled with pg_cron where it is installed (hourly). The rules of 2480 and 5611 are in the builder they call.
set local check_function_bodies = off;

create function app.job_statements_cutoff(p_now timestamptz default now()) returns text
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_day date := app.local_date(p_now);
  v_month date := (app.month_start(app.local_date(p_now)) - interval '1 month')::date;
  v_cut date := app.month_start(app.local_date(p_now)) + ((app.settings()).statement_cutoff_day - 1);
  v_run uuid;
  r record;
  v_built integer := 0;
  v_errors jsonb := '{}'::jsonb;
  v_summary jsonb;
begin
  if v_day <> v_cut or app.local_hour(p_now) < 22 then return 'not_due'; end if;
  v_run := app.job_claim('statements-cutoff', to_char(v_month, 'YYYY-MM'));
  if v_run is null then return 'already_run'; end if;
  begin
    for r in select o.id from owners o
              where o.status in ('active', 'in_default', 'exited')
                and exists (select 1 from vehicles v where v.owner_id = o.id and v.enrollment_date is not null)
                and not exists (select 1 from owner_statements s where s.owner_id = o.id and s.statement_month = v_month and s.status <> 'draft' and s.status <> 'void')
                and not (o.status = 'exited' and exists (select 1 from owner_statements s where s.owner_id = o.id and s.is_final and s.status in ('approved', 'paid')))
              order by o.id
    loop
      begin
        perform app.build_owner_statement(r.id, v_month);
        v_built := v_built + 1;
      exception when others then
        v_errors := v_errors || jsonb_build_object(r.id::text, sqlerrm);
      end;
    end loop;
    v_summary := jsonb_build_object('statement_month', v_month, 'statements_built', v_built, 'errors', v_errors);
    if v_built > 0 then
      perform app.raise_task(p_type => 'approve_owner_statements',
        p_title => format('Approve the owner statements for %s', to_char(v_month, 'FMMonth YYYY')),
        p_detail => format('%s statements are ready on the cutoff day. Approve them so the owners have them now; payout on %s.', v_built, app.payout_date(v_month)),
        p_priority => 'high', p_due_at => app.local_midnight(v_day + 1), p_related_table => 'job_runs', p_related_id => v_run,
        p_dedupe => 'approve_owner_statements_cutoff:' || to_char(v_month, 'YYYY-MM'), p_queue => 'admin');
    end if;
    if v_errors <> '{}'::jsonb then
      perform app.job_fail(v_run, format('%s statement(s) could not be built; see summary', (select count(*) from jsonb_object_keys(v_errors))), v_summary);
      return 'failed';
    end if;
    perform app.job_succeed(v_run, v_summary);
    return 'succeeded';
  exception when others then
    perform app.job_fail(v_run, sqlerrm);
    return 'failed';
  end;
end $$;

create function app.job_statements_draft_alert(p_now timestamptz default now()) returns text
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_day date := app.local_date(p_now);
  v_month date := (app.month_start(app.local_date(p_now)) - interval '1 month')::date;
  v_cut date := app.month_start(app.local_date(p_now)) + ((app.settings()).statement_cutoff_day - 1);
  v_n integer;
begin
  if v_day <= v_cut or v_day > app.payout_date(v_month) or app.local_hour(p_now) < 8 then return 'not_due'; end if;
  select count(*) into v_n from owner_statements where statement_month = v_month and status = 'draft';
  if v_n = 0 then return 'none'; end if;
  perform app.raise_task(p_type => 'statements_still_draft',
    p_title => format('%s owner statement%s for %s still a draft', v_n, case when v_n = 1 then '' else 's' end, to_char(v_month, 'FMMonth YYYY')),
    p_detail => format('The cutoff day was %s. Owners are waiting for their statements: approve each one or say why it waits. Payout on %s.', v_cut, app.payout_date(v_month)),
    p_priority => 'urgent', p_due_at => p_now, p_dedupe => 'statements_still_draft:' || to_char(v_month, 'YYYY-MM'), p_queue => 'admin');
  return 'alerted';
end $$;

revoke all on function app.job_statements_cutoff(timestamptz), app.job_statements_draft_alert(timestamptz) from public, anon, authenticated;
grant execute on function app.job_statements_cutoff(timestamptz), app.job_statements_draft_alert(timestamptz) to service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('carmacars-statements-cutoff', '40 * * * *', $q$select app.job_statements_cutoff()$q$);
    perform cron.schedule('carmacars-statements-draft-alert', '45 * * * *', $q$select app.job_statements_draft_alert()$q$);
  end if;
end $$;
