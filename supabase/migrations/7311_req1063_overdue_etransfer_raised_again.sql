-- 7311 (REQ-1063, follows REQ-121, missed-requests sweep Dec 19). The owner (Nov 27): "The e-transfers u don't know for sure what
-- they correlate to should go to the rental desk doc". 6640 raises one Admin "Overdue e-Transfer" To do per receipt, once
-- (etransfer_receipts.overdue_at). Live Dec 19: the To do for ER-1056 ($600, Dec 15) was raised Dec 18 and closed without a decision
-- the same day; the receipt stayed unmatched, overdue_at was set, so nothing would ever raise it again.
-- Now, each hour before the 6640 job runs: a receipt still unmatched whose overdue To do was raised more than 3 days ago and
-- that has NO open To do naming it (its own To do list, or any open To do whose title names its ER number, such as an
-- agent hand-back) gets its overdue mark cleared, so the job raises a fresh Overdue e-Transfer To do. At most once every 3 days a receipt.
-- No money moves; nothing is matched here.
-- SCHEMA_MARKER 7311.
set local check_function_bodies = off;

alter function app.job_etransfer_overdue(timestamptz, integer) rename to job_etransfer_overdue_pre7311;
create function app.job_etransfer_overdue(p_now timestamptz default now(), p_days integer default 3) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare n_again integer := 0;
begin
  with again as (
    update etransfer_receipts r set overdue_at = null
     where r.status = 'unmatched' and r.overdue_at is not null
       and r.overdue_at < p_now - make_interval(days => greatest(coalesce(p_days, 3), 1))
       and not exists (select 1 from tasks t where t.id = any (r.todo_task_ids) and t.status in ('open', 'in_progress', 'waiting'))
       and not exists (select 1 from tasks t where t.status in ('open', 'in_progress', 'waiting') and r.receipt_number is not null
                         and t.title like '%' || r.receipt_number || '%')
    returning 1)
  select count(*) into n_again from again;
  return app.job_etransfer_overdue_pre7311(p_now, p_days) || jsonb_build_object('raised_again', n_again);
end $$;
revoke all on function app.job_etransfer_overdue_pre7311(timestamptz, integer) from public, anon, authenticated;
grant execute on function app.job_etransfer_overdue_pre7311(timestamptz, integer) to service_role;
revoke all on function app.job_etransfer_overdue(timestamptz, integer) from public, anon, authenticated;
grant execute on function app.job_etransfer_overdue(timestamptz, integer) to service_role;
