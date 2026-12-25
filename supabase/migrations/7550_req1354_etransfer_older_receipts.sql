-- 7550 (REQ-1354): the payments of the e-Transfers recorded before 7548, then the job that pairs every minute. Its own file so
-- the update does not run while 7548 holds the table, and the job starts only once the older receipts know their payments.
-- SCHEMA_MARKER 7550.
update etransfer_receipts r set recorded_payment_ids = e.payment_ids
  from etransfer_reports e where e.id = r.report_id and r.status = 'recorded' and e.payment_ids <> '{}'
   and not exists (select 1 from etransfer_receipts x where x.report_id = r.report_id and x.status = 'recorded' and x.id <> r.id
                     and (x.id = e.receipt_id or (r.id <> e.receipt_id and x.created_at < r.created_at)));

do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    raise warning 'pg_cron is not in this database: the e-Transfer pairing job is not scheduled';
    return;
  end if;
  perform cron.schedule('carmacars-etransfer-pair', '* * * * *', $q$select app.job_etransfer_pair()$q$);
end $$;
