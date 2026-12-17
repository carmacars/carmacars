-- 99: REQ-649 (migration 5612). Admin waives the management fee on one owner statement with a note; the fee returns on the
-- next statement; undo restores it; an approved statement is recomputed; a paid one is refused; the owner sees that it was
-- waived but not the note. Fixtures start with "rq649"; every address is example.test.
select test.suite('99 REQ-649 waive the management fee on one statement');

select test.mk_user('rq649_admin', 'admin');
select test.mk_user('rq649_staff', 'field');
select test.mk_owner('rq649_olga');
select test.mk_vehicle('RQ649A', 'rq649_olga');
select test.mk_renter('rq649_r1', false); select test.mk_renter('rq649_r2', false);
select test.mk_booking('RQ649-O', 'RQ649A', 'rq649_r1', '2026-10-10 10:00', '2026-10-12 10:00', 'closed', 20000);
select app.compute_booking_split(test.id('booking:RQ649-O'));
select test.mk_booking('RQ649-N', 'RQ649A', 'rq649_r2', '2026-11-10 10:00', '2026-11-12 10:00', 'closed', 20000);
select app.compute_booking_split(test.id('booking:RQ649-N'));

select app.build_owner_statement(test.id('owner:rq649_olga'), date '2026-10-01');
create temp view rq649_oct as select * from owner_statements where owner_id = test.id('owner:rq649_olga') and status <> 'void' and statement_month = date '2026-10-01';
create temp table rq649_before as select id, revenue_share_cents as share, payout_cents as payout, owner_revenue_cents as rev from rq649_oct;
select test.ok('the October statement takes a management fee before the waiver', (select share from rq649_before) > 0);

select test.throws('only an Admin waives', $$select app.door(test.id('rq649_staff'), 'aal2', 'ops_do', 'statement_waive_fee', jsonb_build_object('id', (select id from rq649_before), 'note', 'goodwill'))$$, null);
select test.throws('a note is required', $$select app.door(test.id('rq649_admin'), 'aal2', 'ops_do', 'statement_waive_fee', jsonb_build_object('id', (select id from rq649_before), 'note', ' '))$$, null);

select app.door(test.id('rq649_admin'), 'aal2', 'ops_do', 'statement_waive_fee', jsonb_build_object('id', (select id from rq649_before), 'note', 'Goodwill after the late payout'));
select test.eq('the draft statement is rebuilt with no management fee', (select revenue_share_cents from rq649_oct), 0::bigint);
select test.eq('the owner keeps the fee on top of the payout', (select payout_cents from rq649_oct), (select payout + share from rq649_before));
select test.eq('Owner Revenue is unchanged', (select owner_revenue_cents from rq649_oct), (select rev from rq649_before));
select test.eq('the vehicle block carries no fee either', (select coalesce(sum(revenue_share_cents), 0) from owner_statement_vehicles where owner_statement_id = (select id from rq649_oct)), 0::bigint);
select test.eq('the note is kept', (select note from owner_fee_waivers where owner_id = test.id('owner:rq649_olga')), 'Goodwill after the late payout');
select test.eq('Admin sees the note', app.owner_statement_breakdown((select id from rq649_oct), test.id('rq649_admin')) -> 'fee_waived' ->> 'note', 'Goodwill after the late payout');
select test.throws('the same statement is not waived twice', $$select app.owner_statement_waive_fee(test.id('rq649_admin'), jsonb_build_object('id', (select id from rq649_oct), 'note', 'again'))$$, null);

-- the fee returns on the next statement
select app.build_owner_statement(test.id('owner:rq649_olga'), date '2026-11-01');
select test.ok('the November statement takes the fee again', (select revenue_share_cents from owner_statements where owner_id = test.id('owner:rq649_olga') and statement_month = date '2026-11-01' and status <> 'void') > 0);
select test.eq('the terms are untouched', (select count(*) from owner_fee_waivers where owner_id = test.id('owner:rq649_olga')), 1::bigint);

-- undo on the draft restores the fee
select app.owner_statement_waive_fee(test.id('rq649_admin'), jsonb_build_object('id', (select id from rq649_oct), 'undo', true));
select test.eq('undo restores the management fee', (select revenue_share_cents from rq649_oct), (select share from rq649_before));
select test.eq('and the payout', (select payout_cents from rq649_oct), (select payout from rq649_before));

-- an approved statement is recomputed (void and rebuilt)
update owner_statements set status = 'approved', approved_by = test.id('rq649_admin'), approved_at = now() where id = (select id from rq649_oct);
select app.owner_statement_waive_fee(test.id('rq649_admin'), jsonb_build_object('id', (select id from rq649_oct), 'note', 'Second look'));
select test.eq('the approved statement was voided and a new one holds no fee', (select revenue_share_cents from rq649_oct where status = 'approved' or status = 'draft'), 0::bigint);
select test.ok('the first statement is void', (select status from owner_statements where id = (select id from rq649_before)) = 'void');
select test.ok('the owner sees that the fee was waived', app.owner_portal_statement(test.id('rq649_olga'), (select id from rq649_oct where status = 'approved')) -> 'fee_waived' ->> 'at' is not null);
select test.ok('but not the note', position('Goodwill' in app.owner_portal_statement(test.id('rq649_olga'), (select id from rq649_oct where status = 'approved'))::text) = 0);

-- a paid statement is not changed
update owner_statements set status = 'paid' where id = (select id from rq649_oct);
select test.throws('a paid statement is refused', $$select app.owner_statement_waive_fee(test.id('rq649_admin'), jsonb_build_object('id', (select id from rq649_oct), 'undo', true))$$, null);
