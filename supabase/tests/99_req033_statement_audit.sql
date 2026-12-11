-- 99: REQ-033 (migration 5615, with 3100). Every statement is checked against the stored terms: a split whose share kept
-- differs from the Revenue Share in force is flagged; a shareholder car must carry every fee and amount kept from the deposit
-- (shareholder 90%); an overridden split is counted apart. Fixtures start with "rq033"; every address is example.test.
select test.suite('99 REQ-033 statement audit against the stored terms');

select test.mk_user('rq033_admin', 'admin');
select test.mk_user('rq033_field', 'field');
select test.mk_owner('rq033_olga');
select test.mk_vehicle('RQ033A', 'rq033_olga');
select test.mk_renter('rq033_r1', false); select test.mk_renter('rq033_r2', false);
select test.mk_booking('RQ033-1', 'RQ033A', 'rq033_r1', '2026-10-10 10:00', '2026-10-12 10:00', 'closed', 20000);
select app.compute_booking_split(test.id('booking:RQ033-1'));
select test.mk_booking('RQ033-2', 'RQ033A', 'rq033_r2', '2026-10-14 10:00', '2026-10-16 10:00', 'closed', 20000);
select app.compute_booking_split(test.id('booking:RQ033-2'));
select app.build_owner_statement(test.id('owner:rq033_olga'), date '2026-10-01');

create function pg_temp.audit() returns jsonb language sql as $$
  select app.door(test.id('rq033_admin'), 'aal2', 'ops_read', 'statement_terms_audit', jsonb_build_object('owner', test.id('owner:rq033_olga'))) $$;

select test.throws('a field user cannot read the check', $$select app.door(test.id('rq033_field'), 'aal2', 'ops_read', 'statement_terms_audit', '{}'::jsonb)$$, null);
select test.eq('two splits are checked and every statement matches the terms', (pg_temp.audit() ->> 'checked') || '/' || jsonb_array_length(pg_temp.audit() -> 'mismatches'), '2/0');

-- one split carries a share that is not in the terms
update booking_splits set company_share_bps = company_share_bps - 500 where booking_id = test.id('booking:RQ033-2');
select test.eq('a split at the wrong share is listed, with the terms', (select (m ->> 'booking_number') || ':' || (m ->> 'actual_bps') || ':' || (m ->> 'expected_bps')
   from jsonb_array_elements(pg_temp.audit() -> 'mismatches') m), 'RQ033-2:' || ((select company_share_bps from booking_splits where booking_id = test.id('booking:RQ033-2'))) || ':' || ((select company_share_bps + 500 from booking_splits where booking_id = test.id('booking:RQ033-2'))));
update booking_splits set booking_share_override = true where booking_id = test.id('booking:RQ033-2');
select test.eq('an Admin override of the booking is counted apart, not flagged', (pg_temp.audit() ->> 'overridden') || '/' || jsonb_array_length(pg_temp.audit() -> 'mismatches'), '1/0');

-- a shareholder car keeps 90% of what is kept from the deposit
update vehicles set is_shareholder_owned = true where id = test.id('vehicle:RQ033A');
update booking_splits set booking_share_override = false, company_share_bps = (app.settings(date '2026-10-14')).shareholder_company_share_bps, company_only_cents = 4000, pass_through_cents = 1000, shareholder_extra_cents = 5000, owner_revenue_cents = owner_revenue_cents + 5000
 where booking_id = test.id('booking:RQ033-2');
update booking_splits set company_share_bps = (app.settings(date '2026-10-10')).shareholder_company_share_bps where booking_id = test.id('booking:RQ033-1');
select test.eq('a shareholder car whose deposit-kept amounts are all with the shareholder passes', jsonb_array_length(pg_temp.audit() -> 'mismatches'), 0);
update booking_splits set shareholder_extra_cents = 1000, owner_revenue_cents = owner_revenue_cents - 4000 where booking_id = test.id('booking:RQ033-2');
select test.ok('and one that keeps part of them is flagged', (select (m ->> 'problem') like 'shareholder car:%' from jsonb_array_elements(pg_temp.audit() -> 'mismatches') m limit 1));
