-- REQ-352 (7102): points only on a rental paid in full; a refund takes its share back.
-- REQ-560 (7101): an Airwallex dispute's To do closes once evidence is submitted.
-- REQ-297, REQ-580 (7103): an untied Airwallex payment's To do names the likely booking.
-- REQ-390 (7100): the Money tab knows whether the renter has an email, so links go by email first.
-- Fixtures start with "mf".
select test.suite('99 money follow-ups (REQ-352, REQ-560, REQ-297, REQ-390)');

select test.mk_user('mf_admin', 'admin');
select test.mk_owner('mf_owner');
select test.mk_vehicle('mf_car', 'mf_owner');
select test.mk_renter('mf_rita');
select test.mk_renter('mf_paul');
update rewards_settings set enabled = true;
update reward_actions set enabled = true where code in ('rental', 'rebook');

-- ================================================================ REQ-352: paid in full
select test.mk_booking('MF-A', 'mf_car', 'mf_rita', '2031-03-03 10:00', '2031-03-06 10:00', 'returned');
update bookings set status = 'closed' where id = test.id('booking:MF-A');
select test.ok('a rental paid in full earns its points when it closes',
  exists (select 1 from reward_ledger where source_key = 'rental:' || test.id('booking:MF-A') and kind = 'earn' and points > 0));

-- a rental closed with nothing paid earns nothing, then earns once the payment is recorded
create function test.mf_unpaid() returns void language plpgsql as $$
begin
  perform test.mk_booking('MF-B', 'mf_car', 'mf_paul', '2031-04-07 10:00', '2031-04-10 10:00', 'returned');
  update payments set status = 'failed' where booking_id = test.id('booking:MF-B');
  update booking_line_items set payment_id = null where booking_id = test.id('booking:MF-B');
end $$;
select test.mf_unpaid();
update bookings set status = 'closed' where id = test.id('booking:MF-B');
select test.ok('a closed rental with money owed earns nothing yet', app.booking_owed_cents(test.id('booking:MF-B')) > 0
  and not exists (select 1 from reward_ledger where source_key = 'rental:' || test.id('booking:MF-B')));
insert into payments (booking_id, renter_id, purpose, kind, method, amount_cents, status, processed_at)
select b.id, b.renter_id, 'booking_total', 'charge', 'card', app.booking_owed_cents(b.id), 'succeeded', now() from bookings b where b.id = test.id('booking:MF-B');
select test.ok('the last payment of a closed rental earns its points', app.booking_owed_cents(test.id('booking:MF-B')) = 0
  and exists (select 1 from reward_ledger where source_key = 'rental:' || test.id('booking:MF-B') and kind = 'earn' and points > 0));

-- ================================================================ REQ-352: refunds
create table test.mf (k text primary key, v bigint);
insert into test.mf select 'earned', points from reward_ledger where source_key = 'rental:' || test.id('booking:MF-A');
insert into test.mf select 'paid', sum(amount_cents) from payments where booking_id = test.id('booking:MF-A') and status = 'succeeded' and kind = 'charge';
insert into payments (booking_id, renter_id, purpose, kind, method, amount_cents, status, parent_payment_id, processed_at)
select b.id, b.renter_id, 'booking_total', 'refund', 'card', (select v from test.mf where k = 'paid') / 2, 'succeeded', test.id('payment:MF-A'), now()
  from bookings b where b.id = test.id('booking:MF-A');
select test.eq('half the rental refunded takes back half the points',
  (select -sum(points) from reward_ledger where booking_id = test.id('booking:MF-A') and kind = 'reverse')::bigint,
  round((select v from test.mf where k = 'earned') * ((select v from test.mf where k = 'paid') / 2)::numeric / (select v from test.mf where k = 'paid'))::bigint);
select test.ok('a part refund leaves the rental counted for the tier',
  (select reversed_at is null from reward_ledger where source_key = 'rental:' || test.id('booking:MF-A')));
insert into payments (booking_id, renter_id, purpose, kind, method, amount_cents, status, parent_payment_id, processed_at)
select b.id, b.renter_id, 'booking_total', 'refund', 'card', (select v from test.mf where k = 'paid'), 'succeeded', test.id('payment:MF-A'), now()
  from bookings b where b.id = test.id('booking:MF-A');
select test.eq('never more than was earned is taken back',
  (select -sum(points) from reward_ledger where booking_id = test.id('booking:MF-A') and kind = 'reverse')::bigint, (select v from test.mf where k = 'earned'));
select test.ok('a rental refunded in full is marked reversed',
  (select reversed_at is not null from reward_ledger where source_key = 'rental:' || test.id('booking:MF-A')));
insert into payments (booking_id, renter_id, purpose, kind, method, amount_cents, status, parent_payment_id, processed_at)
select b.id, b.renter_id, 'deposit', 'refund', 'card', 5000, 'succeeded', null, now() from bookings b where b.id = test.id('booking:MF-B');
select test.ok('a deposit refund takes no points', not exists (select 1 from reward_ledger where booking_id = test.id('booking:MF-B') and kind = 'reverse'));
-- a second rental earns rebook points too; a damage refund takes nothing; a part refund takes its share of both, rounded on
-- the total; an Admin's Reverse after it takes only what still stands (never more than earned)
select test.mk_booking('MF-C', 'mf_car', 'mf_rita', '2031-05-05 10:00', '2031-05-08 10:00', 'returned');
update bookings set status = 'closed' where id = test.id('booking:MF-C');
insert into test.mf select 'c_paid', sum(amount_cents) from payments where booking_id = test.id('booking:MF-C') and status = 'succeeded' and kind = 'charge';
insert into payments (booking_id, renter_id, purpose, kind, method, amount_cents, status, parent_payment_id, processed_at)
select b.id, b.renter_id, 'damage', 'refund', 'card', 5000, 'succeeded', null, now() from bookings b where b.id = test.id('booking:MF-C');
select test.ok('a damage refund takes no points', not exists (select 1 from reward_ledger where booking_id = test.id('booking:MF-C') and kind = 'reverse'));
insert into test.mf select 'c_ref', (select v from test.mf where k = 'c_paid') / 3;
insert into payments (booking_id, renter_id, purpose, kind, method, amount_cents, status, parent_payment_id, processed_at)
select b.id, b.renter_id, 'booking_total', 'refund', 'card', (select v from test.mf where k = 'c_ref'), 'succeeded', test.id('payment:MF-C'), now()
  from bookings b where b.id = test.id('booking:MF-C');
select test.eq('a third refunded takes a third of the rental and the rebook points, rounded on the total',
  (select string_agg(e.action || ':' || (app.rewards_reversed_of(e.id) = round(e.points * (select v from test.mf where k = 'c_ref')::numeric / (select v from test.mf where k = 'c_paid')))::text, ',' order by e.action)
     from reward_ledger e where e.booking_id = test.id('booking:MF-C') and e.kind = 'earn' and e.action in ('rental', 'rebook')),
  'rebook:true,rental:true');
select app.rewards_admin_do(test.id('mf_admin'), 'rewards_reverse', jsonb_build_object('id', (select id from reward_ledger where source_key = 'rental:' || test.id('booking:MF-C')), 'reason', 'mf check'));
select test.eq('an Admin''s Reverse after a part refund takes only the rest: the total taken back is what was earned',
  (select app.rewards_reversed_of(id) = points from reward_ledger where source_key = 'rental:' || test.id('booking:MF-C')), true);
select test.throws('a second Reverse is refused', $$select app.rewards_admin_do(test.id('mf_admin'), 'rewards_reverse', jsonb_build_object('id', (select id from reward_ledger where source_key = 'rental:' || test.id('booking:MF-C')), 'reason', 'again'))$$, '%Already reversed%');

-- ================================================================ REQ-560: the Airwallex dispute To do
create function test.mf_dispute() returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into disputes (payment_id, booking_id, processor_dispute_ref, amount_cents, reason, status, evidence_due_at)
  values (test.id('payment:MF-A'), test.id('booking:MF-A'), 'dst_mf_1', 10000, 'fraudulent', 'open', now() + interval '7 days') returning id into v;
  perform app.raise_task(p_type => 'airwallex_dispute', p_title => 'Card payment disputed: answer in Airwallex', p_booking => test.id('booking:MF-A'),
    p_related_table => 'disputes', p_related_id => v, p_dedupe => 'airwallex_dispute:dst_mf_1');
  return v;
end $$;
select test.mf_dispute();
select test.eq('an Airwallex dispute has its open To do',
  (select t.status::text from tasks t join disputes d on d.id = t.related_id where d.processor_dispute_ref = 'dst_mf_1' and t.task_type = 'airwallex_dispute'), 'open');
update disputes set evidence_submitted_at = now() where processor_dispute_ref = 'dst_mf_1';
select test.eq('evidence submitted closes the Airwallex dispute To do',
  (select t.status::text from tasks t join disputes d on d.id = t.related_id where d.processor_dispute_ref = 'dst_mf_1' and t.task_type = 'airwallex_dispute'), 'done');

-- ================================================================ REQ-297: likely booking of an untied payment
insert into payment_method_secrets (payment_method_id, processor, fingerprint) values (test.id('card:mf_paul'), 'airwallex', 'airwallex:mf_fp_1')
  on conflict (payment_method_id) do update set fingerprint = excluded.fingerprint;
select test.eq('the same saved card names the renter''s booking',
  app.airwallex_untied_suggest('airwallex:mf_fp_1', null, 12345) #>> '{0,booking_number}', 'MF-B');
select test.eq('no card and no name: no guess', app.airwallex_untied_suggest(null, null, 12345), '[]'::jsonb);
select public.server_airwallex_untied(jsonb_build_object('intent_id', 'int_mf_untied_1', 'amount_cents', 12345,
  'card', 'visa 4242', 'card_name', 'Paul Mf', 'fingerprint', 'airwallex:mf_fp_1'));
select test.ok('the To do names the cardholder and the likely booking',
  (select t.detail like '%cardholder Paul Mf%' and t.detail like '%Likely booking: MF-B%' from tasks t where t.dedupe_key = 'airwallex_untied:int_mf_untied_1'));

-- ================================================================ REQ-390: email first on the Money tab
select test.eq('the Money tab knows the renter has an email', app.booking_money(test.id('mf_admin'), '{"booking": "MF-B"}') ->> 'renter_has_email', 'true');
update renters set email = null where id = test.id('renter:mf_paul');
select test.eq('and when there is none', app.booking_money(test.id('mf_admin'), '{"booking": "MF-B"}') ->> 'renter_has_email', 'false');
