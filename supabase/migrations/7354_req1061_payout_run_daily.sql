-- 7354 (REQ-1061; Abbas Dec 21: "Don't make me press buttons unnecessarily just build the run urself"): an owner payout
-- that Airwallex refused was built again only when someone pressed Build the payout run (Owner money > Payouts) or when
-- the Sunday Admin call deck was built, so the five owners refused for the missing bank name (fixed in train 4z33) sat
-- until a person pressed it. Now the run builds itself every morning (8:30 Toronto); 7357 rebuilds
-- the Dec 10 statements themselves. Building only makes payouts: owner payouts are then approved by job_statements_finalize
-- (6626, owner ready) and sent by the payouts job; staff and partner payouts it makes stay pending_approval for an Admin.
-- SCHEMA_MARKER 7354.

do $$
begin
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise warning 'pg_cron could not be created in this database (%): the daily payout run is not scheduled', sqlerrm;
    return;
  end;
  perform cron.schedule('carmacars-payout-run-daily', '30 13 * * *', $q$select app.payout_run_build(null)$q$);
end $$;
