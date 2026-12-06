-- 99_req803_checkin_wording: REQ-803. Check-in is the pickup, check-out is the return; no database text pairs them the wrong way (6080).
select test.suite('99 REQ-803 check-in and check-out wording');

select test.eq('no function words a return as a check-in',
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('app', 'public') and p.prokind = 'f'
      and p.prosrc ~* '(return check-in|check-in statement|The car was checked in at %s km|a car is checked in while it is on rent|A return is checked in by|hours after check-in|days after check-in|Checked in on another job)'), 0);

select test.eq('the owner trip email trigger says checked out',
  (select count(*)::int from notification_catalogue where code = 'owner_trip_completed' and trigger_text like '%was checked in)%'), 0);

select test.eq('the return time evidence says check-out',
  (select count(*)::int from fee_evidence_rules where sources like '%The return time (check-in)%'), 0);
