-- 99: REQ-579 (migration 5531): Revive an expired booking in one step, on the same booking number, at the same price,
-- with its payments recorded. Also for a renter who already has the car (the pickup has passed). Admins only; a car taken
-- for those dates refuses it and leaves the booking expired. Fixtures start with "r579" and "RV5". Fictional people only.
select test.suite('99 req579 booking revive');

select test.mk_user('r579_admin', 'admin');
select test.mk_user('r579_cs', 'va', 'cs');
select test.mk_user('r579_fin', 'va', 'finance');
update staff_profiles set single_limit_cents = 500000 where user_id in (test.id('r579_cs'), test.id('r579_fin'));
do $$
begin
  insert into test.rq_ids select 'r579car', (app.vehicle_add(test.id('r579_admin'), jsonb_build_object('supply_type', 'company', 'vin', '1XFCXMM0000005531',
    'plate', 'RV531', 'year', 2024, 'make', 'Kia', 'model', 'K5', 'rates', jsonb_build_object('daily', 10000, 'weekend', 10000, 'weekly', 70000, 'monthly', 300000, 'deposit', 30000))) ->> 'vehicle_id')::uuid;
end $$;
create function test.r579_do(p_user text, p_name text, p jsonb) returns jsonb language sql as $$
  select public.door(test.id(p_user), 'aal2', 'ops_do', p_name, p) $$;
-- an offer booked now, then expired as the unpaid-hold job leaves it when the car is not offered again
create function test.r579_expired(p_key text, p_email text, p_from interval, p_phone text) returns uuid language plpgsql as $$
declare v_id uuid;
begin
  v_id := (test.r579_do('r579_admin', 'offer_create', jsonb_build_object('vehicle_id', test.b('r579car'),
    'pickup_at', date_trunc('hour', now()) + p_from, 'return_at', date_trunc('hour', now()) + p_from + interval '3 days',
    'renter', jsonb_build_object('full_name', 'Riley Revive', 'email', p_email, 'mobile', p_phone, 'date_of_birth', '1990-05-06'),
    'coverage_option', 1, 'sales_choice', 'sourced', 'channels', jsonb_build_object('email', true, 'text', false), 'notify', true, 'book_now', true)) ->> 'booking_id')::uuid;
  insert into test.rq_ids values (p_key, v_id);
  perform app.void_rental_agreements(v_id, 'The booking was not paid in time: the hold on the car ended');
  update booking_offers set status = 'expired', responded_at = now() where booking_id = v_id and status in ('sent', 'approved');
  update bookings set status = 'expired', offer_expires_at = null where id = v_id;
  return v_id;
end $$;

select test.r579_expired('r579A', 'riley.a@example.test', interval '8 days', '(289) 555-0811');
create temp table rv_before as select booking_number, total_due_at_booking_cents tot, current_offer_version,
  app.booking_part_open(id, 'rental') + app.booking_part_open(id, 'fees') open_cents from bookings where id = test.b('r579A');

-- ---------------------------------------------------------------- 1. who may revive
select test.throws('customer service does not revive (it records money)',
  format($$select test.r579_do('r579_cs', 'booking_revive', jsonb_build_object('booking', %L))$$, test.b('r579A')), 'An Admin revives');
select test.throws('finance does not revive',
  format($$select test.r579_do('r579_fin', 'booking_revive', jsonb_build_object('booking', %L))$$, test.b('r579A')), 'An Admin revives');
select test.eq('a refused revive leaves the booking expired', test.st('r579A'), 'expired');

-- ---------------------------------------------------------------- 2. one step: reopened, same offer, booked, paid
create temp table rv_r1 as select test.r579_do('r579_admin', 'booking_revive', jsonb_build_object('booking', (select booking_number from rv_before),
  'reason', 'Paid by e-Transfer, could not sign on her phone',
  'payments', jsonb_build_array(jsonb_build_object('covers', 'both', 'method', 'e_transfer', 'amount_cents', (select open_cents from rv_before),
    'received_on', to_char(now() at time zone 'America/Toronto', 'YYYY-MM-DD'), 'reference', 'RV-ET-1')))) r;
select test.eq('revive: the same booking number, the same total, a new offer version',
  (select r ->> 'booking_number' from rv_r1) || '/' || (select total_due_at_booking_cents from bookings where id = test.b('r579A'))
  || '/' || ((select current_offer_version from bookings where id = test.b('r579A')) > (select current_offer_version from rv_before)),
  (select booking_number from rv_before) || '/' || (select tot from rv_before) || '/true');
select test.eq('revive: booked now (the approved version is the current one) and the renter''s user comes back for the agreement',
  (select r #>> '{book_now,status}' from rv_r1) || '/' || (select (offer_approved_version = current_offer_version)::text from bookings where id = test.b('r579A'))
  || '/' || ((select r #>> '{book_now,renter_user_id}' from rv_r1) is not null), 'approved/true/true');
select test.eq('revive: the payment is recorded on the same booking and nothing of the rental or fees is open',
  ((select count(*) from manual_payments where booking_id = test.b('r579A') and covers = 'rental' and voided_at is null) = 1)::text
  || '/' || (app.booking_part_open(test.b('r579A'), 'rental') + app.booking_part_open(test.b('r579A'), 'fees')), 'true/0');
select test.ok('revive: the booking left expired and holds the car', test.st('r579A') in ('pending_payment', 'confirmed'), test.st('r579A'));
select test.eq('revive: no "offer ready" email or text goes to the renter',
  (select count(*) from notification_outbox where booking_id = test.b('r579A') and code = 'renter_offer_ready' and status in ('queued', 'delayed', 'sent')), 0::bigint);
select test.eq('revive: the history says who revived it, on the same number, with the payments',
  (select count(*) from booking_events where booking_id = test.b('r579A') and note like 'Revived by % on the same booking number%1 payment(s) recorded%'), 1::bigint);
select test.eq('revive: the offer_expired To do is closed',
  (select count(*) from tasks where booking_id = test.b('r579A') and task_type = 'offer_expired' and status = 'open'), 0::bigint);
select test.throws('revive: only an expired booking',
  format($$select test.r579_do('r579_admin', 'booking_revive', jsonb_build_object('booking', %L))$$, test.b('r579A')), 'only an expired booking is revived');

-- ---------------------------------------------------------------- 2b. the Admin dialog: one e-Transfer for the rental and the deposit
select test.r579_expired('r579E', 'riley.e@example.test', interval '80 days', '(289) 555-0816');
create temp table rv_r5 as select test.r579_do('r579_admin', 'booking_revive', jsonb_build_object('booking', test.b('r579E'),
  'rental_paid_cents', (select app.booking_part_open(id, 'rental') + app.booking_part_open(id, 'fees') from bookings where id = test.b('r579E')),
  'deposit_paid_cents', 30000, 'method', 'e_transfer', 'reference', 'RV-ET-5')) r;
select test.eq('dialog: the rental with its fees and the deposit are each recorded, by e-Transfer; nothing of the rental is open',
  (select string_agg(distinct covers || ':' || method, ',' order by covers || ':' || method) from manual_payments where booking_id = test.b('r579E') and voided_at is null and covers in ('rental', 'deposit'))
  || '/' || jsonb_array_length((select r -> 'payments' from rv_r5)) || '/' || (app.booking_part_open(test.b('r579E'), 'rental') + app.booking_part_open(test.b('r579E'), 'fees')),
  'deposit:e_transfer,rental:e_transfer/2/0');

-- ---------------------------------------------------------------- 3. the renter already has the car (pickup passed)
select test.r579_expired('r579B', 'riley.b@example.test', interval '20 days', '(289) 555-0812');
update bookings set pickup_at = now() - interval '1 day', return_at = now() + interval '2 days' where id = test.b('r579B');
create temp table rv_r2 as select test.r579_do('r579_admin', 'booking_revive', jsonb_build_object('booking', test.b('r579B'))) r;
select test.eq('pickup passed: revived without new dates; waiting for payment with no payment given',
  (select r #>> '{book_now,status}' from rv_r2) || '/' || test.st('r579B') || '/' || (select count(*) from manual_payments where booking_id = test.b('r579B')),
  'approved/pending_payment/0');

-- ---------------------------------------------------------------- 4. the car is taken: refused, nothing moves
select test.r579_expired('r579C', 'riley.c@example.test', interval '90 days', '(289) 555-0813');
select test.r579_do('r579_admin', 'offer_create', jsonb_build_object('vehicle_id', test.b('r579car'),
  'pickup_at', (select pickup_at from bookings where id = test.b('r579C')) + interval '1 day', 'return_at', (select return_at from bookings where id = test.b('r579C')) + interval '1 day',
  'renter', jsonb_build_object('full_name', 'Robin Other', 'email', 'robin.other@example.test', 'mobile', '(289) 555-0814', 'date_of_birth', '1991-02-03'),
  'coverage_option', 1, 'sales_choice', 'sourced', 'channels', jsonb_build_object('email', true, 'text', false), 'notify', true, 'book_now', true));
-- 7856: the other renter's money is in, so the car is theirs
insert into payments (booking_id, purpose, kind, amount_cents, status) values ((select id from bookings where vehicle_id = test.b('r579car') and status = 'pending_payment' and id <> test.b('r579C') order by booked_at desc, booking_number desc limit 1), 'booking_total', 'charge', 1000, 'succeeded');
select test.throws('car taken: refused with the booking in the way',
  format($$select test.r579_do('r579_admin', 'booking_revive', jsonb_build_object('booking', %L))$$, test.b('r579C')), 'no longer available');
select test.eq('car taken: the booking stays expired', test.st('r579C'), 'expired');

-- ---------------------------------------------------------------- 5. a bad payment refuses the whole revive
select test.r579_expired('r579D', 'riley.d@example.test', interval '60 days', '(289) 555-0815');
select test.throws('a payment of zero is refused',
  format($$select test.r579_do('r579_admin', 'booking_revive', jsonb_build_object('booking', %L, 'payments', jsonb_build_array(jsonb_build_object('covers', 'rental', 'method', 'cash', 'amount_cents', 0))))$$, test.b('r579D')),
  'more than zero');
select test.eq('a refused payment leaves the booking expired', test.st('r579D'), 'expired');

-- ---------------------------------------------------------------- 6. the connector tool
select test.eq('the connector tool revive_booking is the door action', app.api_action('revive_booking') ->> 'name', 'booking_revive');


-- ---------------------------------------------------------------- REQ-860 (6370): revive in silence
select test.r579_expired('r860A', 'riley.silent@example.test', interval '30 days', '(289) 555-0860');
update bookings set pickup_at = now() - interval '9 days', return_at = now() - interval '6 days' where id = test.b('r860A');
create temp table rv860 as select test.r579_do('r579_admin', 'booking_revive', jsonb_build_object('booking', (select booking_number from bookings where id = test.b('r860A')),
  'reason', 'Paid and returned; revived in silence', 'silent', true, 'signature_override_reason', 'Renter already had the car')) r;
select test.eq('silent revive: the booking is marked do not email and silent comes back', (select do_not_email::text from bookings where id = test.b('r860A')) || '/' || (select r ->> 'silent' from rv860), 'true/true');
select test.eq('silent revive: the history says the signature is overridden',
  (select count(*) from booking_events where booking_id = test.b('r860A') and note like '%Revived in silence%signature is overridden%'), 1::bigint);
select test.eq('silent revive: no renter notice queued',
  (select count(*) from notification_outbox where booking_id = test.b('r860A') and status in ('queued', 'delayed', 'sent')), 0::bigint);
select test.eq('silent revive: no agreement made by the auto job', app.booking_needs_agreement((select b from bookings b where id = test.b('r860A')))::text, 'false');

-- ---------------------------------------------------------------- REQ-860 follow-up (6371): correct a handover time, open a claim
select test.r579_expired('r860B', 'riley.close@example.test', interval '130 days', '(289) 555-0861');
create temp table rv860b as select test.r579_do('r579_admin', 'booking_revive', jsonb_build_object('booking', (select booking_number from bookings where id = test.b('r860B')),
  'reason', 'close out', 'silent', true, 'payments', jsonb_build_array(jsonb_build_object('covers', 'both', 'method', 'e_transfer', 'amount_cents',
    (select app.booking_part_open(id, 'rental') + app.booking_part_open(id, 'fees') from bookings where id = test.b('r860B')), 'reference', 'RV-ET-860')))) r;
select test.r579_do('r579_admin', 'handover_override', jsonb_build_object('booking', test.b('r860B'), 'kind', 'past_trip',
  'pickup_at', now() - interval '9 days', 'return_at', now() - interval '6 days', 'signature_override_reason', 'test close out', 'reason', 'Closing out a rental that already happened')) ;
select test.throws('customer service does not correct a time',
  format($$select test.r579_do('r579_cs', 'handover_time_correct', jsonb_build_object('booking', %L, 'which', 'in', 'at', now() - interval '5 days', 'reason', 'wrong time'))$$, test.b('r860B')), 'Only an Admin');
select test.throws('a correction needs a reason',
  format($$select test.r579_do('r579_admin', 'handover_time_correct', jsonb_build_object('booking', %L, 'which', 'in', 'at', now() - interval '5 days', 'reason', 'x'))$$, test.b('r860B')), 'Say why');
select test.r579_do('r579_admin', 'handover_time_correct', jsonb_build_object('booking', test.b('r860B'), 'which', 'in', 'at', now() - interval '5 days', 'reason', 'Renter returned a day later'));
select test.eq('the return time is corrected and logged',
  ((select checked_in_at from bookings where id = test.b('r860B')) between now() - interval '5 days 1 hour' and now() - interval '4 days 23 hours')::text
  || '/' || (select count(*) from booking_events where booking_id = test.b('r860B') and kind = 'handover_time_corrected')::text, 'true/1');
select test.throws('claim: customer service does not open one',
  format($$select test.r579_do('r579_cs', 'booking_claim_create', jsonb_build_object('booking', %L, 'description', 'Scratch', 'damage_cost_cents', 50000))$$, test.b('r860B')), 'An Admin opens');
create temp table rv860c as select test.r579_do('r579_admin', 'booking_claim_create', jsonb_build_object('booking', test.b('r860B'), 'description', 'Scratched rear bumper found at return',
  'damage_cost_cents', 50000, 'payments', jsonb_build_array(jsonb_build_object('amount_cents', 20000, 'method', 'e-Transfer', 'reference', 'RV-DMG-1')))) r;
select test.eq('claim: opened on the booking with the payment in its ledger',
  (select r ->> 'received_cents' from rv860c) || '/' || (select count(*) from claims where booking_id = test.b('r860B'))::text
  || '/' || (select coalesce(sum(amount_cents), 0) from claim_ledger_entries where claim_id = (select (r ->> 'claim_id')::uuid from rv860c) and kind = 'renter_at_cost')::text, '20000/1/20000');

-- REQ-863 (migration 6372): the sign-in email change (folded in here, test budget)
-- Fixtures start with "r863". Fictional people only.
select test.mk_user('r863_admin', 'admin');
select test.mk_user('r863_cs', 'va', 'cs');
select test.mk_user('r863_u', 'renter');
select test.mk_user('r863_other', 'renter');
create function test.r863_do(p_user text, p jsonb) returns jsonb language sql as $$
  select public.door(test.id(p_user), 'aal2', 'ops_do', 'account_email_change', p) $$;

select test.throws('customer service does not change a sign-in email',
  format($$select test.r863_do('r863_cs', jsonb_build_object('user', %L, 'email', 'new.r863@example.test', 'reason', 'owner asked'))$$, test.id('r863_u')), 'An Admin changes');
select test.throws('a reason is needed',
  format($$select test.r863_do('r863_admin', jsonb_build_object('user', %L, 'email', 'new.r863@example.test', 'reason', 'x'))$$, test.id('r863_u')), 'reason');
select test.throws('a bad address is refused',
  format($$select test.r863_do('r863_admin', jsonb_build_object('user', %L, 'email', 'nope', 'reason', 'owner asked'))$$, test.id('r863_u')), 'email address');

create temp table r863 as select test.r863_do('r863_admin', jsonb_build_object('user', test.id('r863_u'), 'email', 'New.R863@Example.test', 'reason', 'owner asked for a new address')) r;
select test.eq('the same user takes the new address, in lower case', (select email from users where id = test.id('r863_u')) || '/' || (select r ->> 'user_id' from r863), 'new.r863@example.test/' || test.id('r863_u')::text);
select test.eq('run again: nothing changes, the user comes back for the sign-in',
  (test.r863_do('r863_admin', jsonb_build_object('user', test.id('r863_u'), 'email', 'new.r863@example.test', 'reason', 'owner asked for a new address')) ->> 'changed') || '/'
  || (select r ->> 'old_email' is not null from r863)::text, 'false/true');

-- the owner already signed in on the new address (an empty second account): the owner record moves to it
select test.mk_user('r863_o', 'renter');
select test.mk_user('r863_empty', 'renter');
insert into owners (user_id, owner_type, legal_name, email) select test.id('r863_o'), 'individual', 'Salah Test', u.email from users u where u.id = test.id('r863_o');
create temp table r863b as select test.r863_do('r863_admin', jsonb_build_object('owner', (select id::text from owners where user_id = test.id('r863_o')),
  'email', (select email from users where id = test.id('r863_empty')), 'reason', 'owner already signed in on the new address')) r;
select test.eq('relink: the owner record now belongs to the account on the new address',
  ((select user_id from owners where legal_name = 'Salah Test') = test.id('r863_empty'))::text || '/' || (select r ->> 'relinked' from r863b), 'true/true');
select test.throws('an account that holds data is not taken over',
  format($$select test.r863_do('r863_admin', jsonb_build_object('user', %L, 'email', (select email from users where id = test.id('r863_empty')), 'reason', 'owner asked'))$$, test.id('r863_other')), 'holds data');
