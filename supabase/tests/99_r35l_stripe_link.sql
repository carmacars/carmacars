-- 99: link a payment taken outside the platform (migration 1081; the nightly list of unlinked Stripe payments went in 6549,
-- docs/changes/2026-11-08-r35-live-map-speed-stripe-link.md). The website reads the payment at Stripe (mocked here as its
-- answer, "verified"); the database checks the currency, the amount, that nothing has it yet, and records it as a rental
-- payment or as the deposit (held or captured, per its status). Fixtures start with "xs"; every address is example.test.
select test.suite('99 r35l stripe link');
select test.mk_user('xs_admin', 'admin');
select test.mk_user('xs_fin', 'va', 'finance');
select test.mk_owner('xs_o');
select test.mk_vehicle('XSA', 'xs_o');
select test.mk_vehicle('XSB', 'xs_o');
select test.mk_vehicle('XSC', 'xs_o');
select test.mk_renter('xs_r');
select test.mk_renter('xs_q');
-- XS-1 and XS-5 owe a rental line ($226.00 with HST); XS-2, XS-3 and XS-6 have their $1,000 deposit to take
select test.mk_booking('XS-1', 'XSA', 'xs_r', '2026-12-05 10:00', '2026-12-08 10:00', 'confirmed', 30000);
select test.mk_line('XS-1', 'rental_charge', 20000, false);
select test.mk_booking('XS-2', 'XSA', 'xs_q', '2026-12-15 10:00', '2026-12-18 10:00', 'confirmed', 30000);
select test.mk_booking('XS-3', 'XSB', 'xs_q', '2026-12-05 10:00', '2026-12-08 10:00', 'confirmed', 30000);
-- XS-5's pickup is in 5 days (the amount guess looks 30 days around the payment)
select test.mk_booking('XS-5', 'XSC', 'xs_q', to_char((now() + interval '5 days') at time zone 'America/Toronto', 'YYYY-MM-DD HH24:00'),
  to_char((now() + interval '8 days') at time zone 'America/Toronto', 'YYYY-MM-DD HH24:00'), 'confirmed', 30000);
select test.mk_line('XS-5', 'rental_charge', 20111, false);   -- an amount no other suite's booking has open
select test.mk_booking('XS-6', 'XSB', 'xs_q', '2027-01-05 10:00', '2027-01-08 10:00', 'confirmed', 30000);
create function test.xs_link(p_booking text, p_as text, p_verified jsonb, p_user text default 'xs_admin') returns jsonb language sql as $$
  select app.door(test.id(p_user), 'aal2', 'admin_do', 'link_stripe_payment', jsonb_build_object('booking', p_booking, 'as', p_as, 'verified', p_verified)) $$;
create function test.xs_v(p_id text, p_status text, p_cents bigint, p_currency text default 'cad', p_last4 text default '4242') returns jsonb language sql immutable as $$
  select jsonb_build_object('intent_id', 'pi_' || p_id, 'charge_id', 'ch_' || p_id, 'status', p_status, 'amount_cents', p_cents,
                            'capturable_cents', case when p_status = 'requires_capture' then p_cents else 0 end, 'currency', p_currency, 'last4', p_last4, 'brand', 'visa') $$;

-- ================================================================ 1. the checks
select test.eq('the open amount the tests use', app.booking_part_open(test.id('booking:XS-1'), 'balance'), 22600::bigint);
select test.throws('Admins only: Finance is refused', $$select test.xs_link('XS-1', 'rental', test.xs_v('xsrent0001', 'succeeded', 22600), 'xs_fin')$$, 'Only an Admin');
select test.throws('read at Stripe first', $$select test.xs_link('XS-1', 'rental', null)$$, 'read at Stripe first');
select test.throws('Canadian dollars only', $$select test.xs_link('XS-1', 'rental', test.xs_v('xsrent0001', 'succeeded', 22600, 'usd'))$$, 'USD, not Canadian dollars');
select test.throws('a hold is not a rental payment', $$select test.xs_link('XS-1', 'rental', test.xs_v('xsrent0001', 'requires_capture', 22600))$$, 'link it as the deposit');
select test.throws('a payment that did not go through', $$select test.xs_link('XS-1', 'rental', test.xs_v('xsrent0001', 'requires_payment_method', 22600))$$, 'not paid');
select test.throws('no more than is open for the rental and fees', $$select test.xs_link('XS-1', 'rental', test.xs_v('xsrent0001', 'succeeded', 30000))$$, 'more than the $226.00 open');
select test.throws('a payment with no card', $$select test.xs_link('XS-1', 'rental', test.xs_v('xsrent0001', 'succeeded', 22600, 'cad', null))$$, 'no card');

-- ================================================================ 2. a rental payment
select test.lives('a charge taken in the Stripe Dashboard, linked as a rental payment', $$select test.xs_link('XS-1', 'rental', test.xs_v('xsrent0001', 'succeeded', 22600))$$);
select test.eq('recorded as a card payment with its Stripe ids and the card Stripe read',
  (select p.method || '/' || p.card_last4 || '/' || p.amount_cents || '/' || p.status || '/' || x.processor || '/' || x.processor_payment_id || '/' || x.processor_charge_id || '/' || m.stripe_verified
     from payments p join payment_processor_details x on x.payment_id = p.id join manual_payments m on m.payment_id = p.id
    where p.booking_id = test.id('booking:XS-1') and x.processor_payment_id = 'pi_xsrent0001'), 'card/4242/22600/succeeded/stripe/pi_xsrent0001/ch_xsrent0001/true');
select test.eq('nothing is open on XS-1 any more', app.booking_part_open(test.id('booking:XS-1'), 'balance'), 0::bigint);
select test.eq('the link is audited', (select a.after ->> 'as' || '/' || (a.after ->> 'intent_id') from audit_log a where a.action = 'link_stripe_payment' and a.entity_id = test.id('booking:XS-1')::text), 'rental/pi_xsrent0001');
select test.throws('the same Stripe payment twice is refused', $$select test.xs_link('XS-5', 'rental', test.xs_v('xsrent0001', 'succeeded', 22600))$$, 'already linked');
select test.throws('its charge id alone is known too',
  $$select test.xs_link('XS-5', 'rental', test.xs_v('xsrent0001', 'succeeded', 22600) || '{"intent_id": "pi_xsother0001"}')$$, 'already linked');
select test.throws('nothing open: a later charge is recorded another way', $$select test.xs_link('XS-1', 'rental', test.xs_v('xsrent0002', 'succeeded', 1000))$$, 'Nothing is open');

-- ================================================================ 3. the deposit
select test.lives('a deposit hold taken in the Dashboard, linked as the deposit', $$select test.xs_link('XS-2', 'deposit', test.xs_v('xsdep0002', 'requires_capture', 100000))$$);
select test.eq('kept as held: released or captured from Settle the deposit',
  (select d.method || '/' || d.status || '/' || d.amount_cents || '/' || p.kind || '/' || p.status from deposits d join payments p on p.id = d.hold_payment_id
    where d.booking_id = test.id('booking:XS-2')), 'card_hold/held/100000/hold/authorized');
select test.lives('a deposit charged through a payment link, linked as the deposit', $$select test.xs_link('XS-3', 'deposit', test.xs_v('xsdep0003', 'succeeded', 100000))$$);
select test.eq('kept as captured',
  (select d.method || '/' || d.status || '/' || d.captured_cents || '/' || p.purpose || '/' || p.kind || '/' || p.status || '/' || x.processor_payment_id
     from deposits d join payments p on p.id = d.hold_payment_id join payment_processor_details x on x.payment_id = p.id
    where d.booking_id = test.id('booking:XS-3')), 'charged/captured/100000/deposit/charge/succeeded/pi_xsdep0003');
select test.ok('the deposit link is audited and on the booking''s history',
  exists (select 1 from audit_log a where a.action = 'link_stripe_payment' and a.entity_id = test.id('booking:XS-3')::text and a.after ->> 'as' = 'deposit')
  and exists (select 1 from deposit_events e join deposits d on d.id = e.deposit_id where d.booking_id = test.id('booking:XS-3') and e.kind = 'taken'));
select test.throws('a deposit already taken', $$select test.xs_link('XS-3', 'deposit', test.xs_v('xsdep0004', 'succeeded', 100000))$$, 'already been taken');
select test.throws('the whole deposit', $$select test.xs_link('XS-6', 'deposit', test.xs_v('xsdep0006', 'succeeded', 50000))$$, 'the deposit on XS-6 is $1,000.00');
select test.throws('a deposit refunded or cancelled at Stripe', $$select test.xs_link('XS-6', 'deposit', test.xs_v('xsdep0006', 'canceled', 100000))$$, 'only a paid payment or a hold');

-- ================================================================ 4. REQ-1028 (6549): linking stays when the Stripe list goes (the rest is in 99_req741_airwallex.sql)
select test.lives('linking a payment still works', $$select test.xs_link('XS-5', 'rental', test.xs_v('xsamt00001', 'succeeded', app.booking_part_open(test.id('booking:XS-5'), 'balance')))$$);
select test.throws('the Money door has no Stripe list', $$select app.door(test.id('xs_admin'), 'aal2', 'ops_read', 'stripe_unlinked', '{}')$$, 'Unknown screen');
select test.ok('linking is the service role''s and an Admin''s only',
  not has_function_privilege('anon', 'app.link_stripe_payment(uuid, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.server_stripe_link_untied(uuid, uuid, jsonb)', 'execute'));
