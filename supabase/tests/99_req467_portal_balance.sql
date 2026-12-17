-- 99: REQ-467. The owner portal shows what the statement says, computed from the owner's terms: the money page lists the
-- approved statement with its payout, an open invoice with its balance; the statement page's totals are the statement row;
-- Owner Revenue less the share of the terms is the net earnings. No one-page "balance" email exists for owners.
-- Fixtures start with "rq467"; every address is example.test.
select test.suite('99 REQ-467 owner portal balance equals the statement from the terms');

select test.mk_user('rq467_admin', 'admin');
select test.mk_owner('rq467_olga');
select test.mk_vehicle('RQ467A', 'rq467_olga', p_enrolled => date '2031-01-01');
select test.mk_renter('rq467_r1', false); select test.mk_renter('rq467_r2', false);
select test.mk_booking('RQ467-1', 'RQ467A', 'rq467_r1', '2033-03-02 10:00', '2033-03-05 10:00', 'closed', 30000);
select app.compute_booking_split(test.id('booking:RQ467-1'));
select test.mk_booking('RQ467-2', 'RQ467A', 'rq467_r2', '2033-03-10 10:00', '2033-03-12 10:00', 'closed', 20000);
select app.compute_booking_split(test.id('booking:RQ467-2'));
select app.build_owner_statement(test.id('owner:rq467_olga'), date '2033-03-01');
create temp view rq467_st as select * from owner_statements where owner_id = test.id('owner:rq467_olga') and statement_month = date '2033-03-01' and status <> 'void';
select test.ok('the statement has revenue', (select owner_revenue_cents from rq467_st) > 0);
select test.eq('Owner Revenue less the share in the terms is the net earnings (no costs or fees on this car)',
  (select owner_revenue_cents - revenue_share_cents from rq467_st), (select net_earnings_cents from rq467_st));
select test.eq('and the share is the terms'' percentage of it, to the cent of each rental',
  (select abs(revenue_share_cents - round(owner_revenue_cents * (app.vehicle_terms(test.id('vehicle:RQ467A'), date '2033-03-05')).revenue_share_bps / 10000.0)) <= 2 from rq467_st), true);
update owner_statements set status = 'approved', approved_by = test.id('rq467_admin'), approved_at = now() where id = (select id from rq467_st);

select test.eq('the money page lists the statement with the payout of the statement',
  (select (s ->> 'payout_cents')::bigint from jsonb_array_elements(app.owner_portal_money(test.id('rq467_olga')) -> 'statements') s where (s ->> 'id')::uuid = (select id from rq467_st)),
  (select payout_cents from rq467_st));
select test.eq('the statement page shows the same totals',
  (app.owner_portal_statement(test.id('rq467_olga'), (select id from rq467_st)) -> 'statement' ->> 'payout_cents')::bigint, (select payout_cents from rq467_st));
select test.eq('and the same Owner Revenue and share',
  (app.owner_portal_statement(test.id('rq467_olga'), (select id from rq467_st)) -> 'statement' ->> 'owner_revenue_cents') || '/' || (app.owner_portal_statement(test.id('rq467_olga'), (select id from rq467_st)) -> 'statement' ->> 'revenue_share_cents'),
  (select owner_revenue_cents || '/' || revenue_share_cents from rq467_st));
select test.eq('the cars on the statement add up to the statement',
  (select sum((v -> 'totals' ->> 'owner_revenue_cents')::bigint) from jsonb_array_elements(app.owner_portal_statement(test.id('rq467_olga'), (select id from rq467_st)) -> 'vehicles') v),
  (select owner_revenue_cents from rq467_st));

-- an invoice: the portal balance is the invoice balance
insert into owner_invoices (owner_id, vehicle_id, invoice_number, kind, period_month, billing_date, status, fees_cents, hst_cents, paid_cents)
values (test.id('owner:rq467_olga'), test.id('vehicle:RQ467A'), 'INV-RQ467', 'monthly', date '2033-03-01', date '2033-03-15', 'issued', 30000, 3900, 10000);
select test.eq('the portal invoice balance is fees and HST less what is paid',
  (select (i ->> 'balance_cents')::bigint from jsonb_array_elements(app.owner_portal_money(test.id('rq467_olga')) -> 'invoices') i where i ->> 'invoice_number' = 'INV-RQ467'), 23900::bigint);

-- no one-page balance email for an owner
select test.eq('there is no owner balance-page notice in the catalogue',
  (select count(*) from notification_catalogue where audience = 'owner' and (code ilike '%balance_page%' or code ilike '%balance_summary%' or code ilike '%owner_balance%')), 0::bigint);
