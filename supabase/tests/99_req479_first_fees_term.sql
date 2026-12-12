-- 99: REQ-479 (migration 5614, with 0238 and 0077). The first fees (the first and last month invoice) are requested from the
-- owner by default; a payout deduction only when that owner's terms say so; a new owner's fees default to bank debit.
-- The 15th run and a missed payment from the next month's revenue are asserted in 24_owner_debit.sql and 99_r48rw_owner_money.sql.
-- Fixtures start with "rq479"; every address is example.test.
select test.suite('99 REQ-479 first fees: requested by default, payout deduction by the owner''s terms');

select test.mk_user('rq479_admin', 'admin');
select test.mk_owner('rq479_default');
select test.mk_owner('rq479_payout');
select test.mk_vehicle('RQ479D', 'rq479_default');
select test.mk_vehicle('RQ479P', 'rq479_payout');
insert into vehicle_onboardings (vehicle_id, status) select test.id('vehicle:RQ479D'), 'terms_set' where not exists (select 1 from vehicle_onboardings where vehicle_id = test.id('vehicle:RQ479D'));
insert into vehicle_onboardings (vehicle_id, status) select test.id('vehicle:RQ479P'), 'terms_set' where not exists (select 1 from vehicle_onboardings where vehicle_id = test.id('vehicle:RQ479P'));

select test.eq('a new owner pays fees by bank debit', (select fees_paid_from from owners where id = test.id('owner:rq479_default')), 'debit');
select test.eq('a new owner is asked to pay the first fees', (select first_fees_from from owners where id = test.id('owner:rq479_default')), 'request');
select test.eq('so the screen preselects Send invoice now', app.first_last_state(test.id('vehicle:RQ479D')) ->> 'default_action', 'send');
select test.throws('a payout deduction is refused for that owner', format($$select app.first_last_choose(%L, jsonb_build_object('vehicle_id', %L, 'action', 'deduct', 'amount_cents', 56800))$$, test.id('rq479_admin'), test.id('vehicle:RQ479D')), 'ask the owner to pay');
select test.eq('the request is sent: an invoice debited on the 15th, nothing deducted from a payout',
  (select (r -> 'invoice' ->> 'status') from (select app.first_last_choose(test.id('rq479_admin'), jsonb_build_object('vehicle_id', test.id('vehicle:RQ479D'), 'action', 'send', 'amount_cents', 56800)) r) x), 'issued');
select test.eq('and its collect_by is the bank debit', (select collect_by || '/' || coalesce(deduct_from_payout_on::text, '-') from owner_invoices where vehicle_id = test.id('vehicle:RQ479D') and kind = 'upfront' and status <> 'void'), 'bank_debit/-');

-- the owner whose terms say payout
select test.throws('only an Admin sets the term', $$select app.door(test.id('rq479_default'), 'aal2', 'ops_do', 'owner_first_fees_from', jsonb_build_object('owner', test.id('owner:rq479_payout'), 'first_fees_from', 'payout'))$$, null);
select app.door(test.id('rq479_admin'), 'aal2', 'ops_do', 'owner_first_fees_from', jsonb_build_object('owner', test.id('owner:rq479_payout'), 'first_fees_from', 'payout'));
select test.eq('the Admin reads it back', app.door(test.id('rq479_admin'), 'aal2', 'ops_read', 'owner_first_fees_from', jsonb_build_object('owner', test.id('owner:rq479_payout'))) ->> 'first_fees_from', 'payout');
select test.eq('the screen now preselects Deduct from payouts', app.first_last_state(test.id('vehicle:RQ479P')) ->> 'default_action', 'deduct');
select app.first_last_choose(test.id('rq479_admin'), jsonb_build_object('vehicle_id', test.id('vehicle:RQ479P'), 'action', 'deduct', 'amount_cents', 56800));
select test.eq('the first fees of that owner are deducted from payouts', (select collect_by from owner_invoices where vehicle_id = test.id('vehicle:RQ479P') and kind = 'upfront' and status <> 'void'), 'payout');
select test.eq('the other owner is unchanged', (select first_fees_from from owners where id = test.id('owner:rq479_default')), 'request');
