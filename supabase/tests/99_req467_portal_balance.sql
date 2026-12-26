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

-- REQ-1346: anything a renter owes has a way to pay it. A charge after the return (rq467_r1, closed), and an invoice of its
-- own on an expired booking (rq467_r2), each seen and payable only by that renter.
update renters set user_id = test.mk_user('rq467_u1', 'renter'), email = 'rq467.one@example.test' where id = test.id('renter:rq467_r1');
update renters set user_id = test.mk_user('rq467_u2', 'renter'), email = 'rq467.two@example.test' where id = test.id('renter:rq467_r2');
insert into booking_statements (id, booking_id, statement_number, kind, issued_at) values (test.id('rq467_st'), test.id('booking:RQ467-1'), 'RS-RQ467', 'check_in', timestamptz '2033-03-05 12:00 America/Toronto');
insert into booking_line_items (booking_id, charge_type, description, quantity, unit_amount_cents, amount_cents, hst_applies, hst_cents, revenue_class, stage, statement_id)
select test.id('booking:RQ467-1'), f.code, 'Cleaning', 1, 5000, 5000, true, 650, f.revenue_class, 'check_in', test.id('rq467_st') from fee_types f where f.code = 'custom_fee';
create function test.rq467_tok(p text) returns text language sql immutable as $$ select encode(sha256(('rq467-' || p)::bytea), 'hex') $$;
create function test.rq467_bal(p_number text, p_user text) returns jsonb language sql stable as $$ select public.renter_balance(test.id('booking:' || p_number), test.id(p_user)) $$;
select test.eq('a charge after the return shows as owed on the closed booking', test.rq467_bal('RQ467-1', 'rq467_u1') ->> 'later_cents', '5650');
select test.eq('and on the page of the renter''s trips', public.renter_owed(test.id('rq467_u1')) #>> '{trips,0,cents}', '5650');
select test.throws('another renter cannot open it', $$select test.rq467_bal('RQ467-1', 'rq467_u2')$$);
select test.throws('nor make its pay link', $$select public.renter_later_payreq(test.id('booking:RQ467-1'), test.id('rq467_u2'), test.rq467_tok('a'))$$);
create temp table rq467_pay as select public.renter_later_payreq(test.id('booking:RQ467-1'), test.id('rq467_u1'), test.rq467_tok('b')) v;
select test.eq('the renter''s pay link is for exactly what is owed', (select (v ->> 'covers') || ' ' || (v ->> 'amount_cents') from rq467_pay), 'later 5650');
select test.eq('still owed: the money may be taken', (select public.server_payreq_still_owed((v ->> 'id')::uuid) ->> 'ok' from rq467_pay), 'true');
-- two links by staff: one for what the statement asks, one for more (something not on a statement yet)
insert into payment_requests (booking_id, renter_id, kind, covers, amount_cents, reason, token_sha256, channel, expires_at, created_by)
select test.id('booking:RQ467-1'), test.id('renter:rq467_r1'), 'charge', 'later', x.c, 'Charges', test.rq467_tok(x.t), 'link', now() + interval '1 day', test.id('rq467_admin') from (values (5650, 'd'), (99900, 'e')) x (c, t);
insert into payments (booking_id, renter_id, purpose, kind, method, amount_cents, status, processed_at)
values (test.id('booking:RQ467-1'), test.id('renter:rq467_r1'), 'post_rental', 'charge', 'card', 5650, 'succeeded', now());
select test.eq('paid another way meanwhile: the open link takes nothing', (select public.server_payreq_still_owed((v ->> 'id')::uuid) ->> 'ok' from rq467_pay), 'false');
select test.eq('nor does the staff link for the same charge; one for something else still works',
  (select string_agg(public.server_payreq_still_owed(id) ->> 'ok', ',' order by amount_cents) from payment_requests where token_sha256 in (test.rq467_tok('d'), test.rq467_tok('e'))), 'false,true');
select test.eq('and nothing is owed any more', test.rq467_bal('RQ467-1', 'rq467_u1') ->> 'later_cents', '0');
select test.throws('so no new link', $$select public.renter_later_payreq(test.id('booking:RQ467-1'), test.id('rq467_u1'), test.rq467_tok('c'))$$, 'Nothing is owing');

select test.mk_user('rq467_sales', 'va', 'sales');
select test.mk_booking('RQ467-3', 'RQ467A', 'rq467_r2', '2033-04-10 10:00', '2033-04-12 10:00', 'expired', 20000);
select test.throws('Sales does not make invoices', $$select app.door(test.id('rq467_sales'), 'aal2', 'ops_do', 'invoice_quick', '{"booking": "RQ467-3", "description": "Late cancellation", "amount_cents": 10000}')$$);
create temp table rq467_inv as select app.door(test.id('rq467_admin'), 'aal2', 'ops_do', 'invoice_quick', '{"booking": "RQ467-3", "description": "Late cancellation", "amount_cents": 10000}') v;
select test.eq('a fee on an expired booking: an invoice with HST, emailed, with its pay link',
  (select (v ->> 'total_cents') || ' ' || (v ->> 'emailed') || ' ' || (v ->> 'pay_url' = rtrim((app.settings()).notify_base_url, '/') || '/pay/invoice/' || i.view_token) || ' ' || i.sent_to
     from rq467_inv join partner_invoices i on i.id = (v ->> 'id')::uuid), '11300 true true rq467.two@example.test');
select test.eq('the renter finds it on the booking and on their trips', (test.rq467_bal('RQ467-3', 'rq467_u2') #>> '{invoices,0,balance_cents}') || ' ' || jsonb_array_length(public.renter_owed(test.id('rq467_u2')) -> 'invoices'), '11300 1');
select app.door(test.id('rq467_admin'), 'aal2', 'ops_do', 'invoice_quick', '{"booking": "RQ467-3", "description": "Repair", "amount_cents": 90000, "to_name": "Some Insurer", "to_email": "claims@insurer.example.test"}');
select test.eq('billed to someone else without an email: never sent to the renter',
  app.door(test.id('rq467_admin'), 'aal2', 'ops_do', 'invoice_quick', '{"booking": "RQ467-3", "description": "Repair", "amount_cents": 90000, "to_name": "Other Insurer"}') ->> 'emailed', 'false');
select test.eq('an invoice to an insurer about the same booking is never shown to the renter', jsonb_array_length(public.renter_owed(test.id('rq467_u2')) -> 'invoices'), 1);
select test.eq('the invoice builder opens with the renter of the booking', app.door(test.id('rq467_admin'), 'aal2', 'ops_read', 'invoice_for', '{"booking": "RQ467-3"}') ->> 'to_email', 'rq467.two@example.test');
