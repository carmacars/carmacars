-- 99: REQ-800 (migration 5732): an Admin allows two live bookings on the same car at the same time, with a reason, logged and
-- shown on both bookings. Staff are refused; every other booking still sees the car as taken. Fixtures start with "r800" and
-- "OV7". Fictional people only.
select test.suite('99 req800 overlap override');

select test.mk_user('r800_admin', 'admin');
select test.mk_user('r800_cs', 'va', 'cs');
update staff_profiles set single_limit_cents = 500000 where user_id = test.id('r800_cs');
do $$
begin
  insert into test.rq_ids select 'r800car', (app.vehicle_add(test.id('r800_admin'), jsonb_build_object('supply_type', 'company', 'vin', '1XFCXMM0000005732',
    'plate', 'OV732', 'year', 2024, 'make', 'Kia', 'model', 'K5', 'rates', jsonb_build_object('daily', 10000, 'weekend', 10000, 'weekly', 70000, 'monthly', 300000, 'deposit', 30000))) ->> 'vehicle_id')::uuid;
end $$;
create function test.r800_do(p_user text, p_name text, p jsonb) returns jsonb language sql as $$
  select public.door(test.id(p_user), 'aal2', 'ops_do', p_name, p) $$;
create function test.r800_offer(p_key text, p_email text, p_from interval, p_phone text) returns uuid language plpgsql as $$
declare v_id uuid;
begin
  v_id := (test.r800_do('r800_admin', 'offer_create', jsonb_build_object('vehicle_id', test.b('r800car'),
    'pickup_at', date_trunc('hour', now()) + p_from, 'return_at', date_trunc('hour', now()) + p_from + interval '3 days',
    'renter', jsonb_build_object('full_name', 'Ola Overlap', 'email', p_email, 'mobile', p_phone, 'date_of_birth', '1990-05-06'),
    'coverage_option', 1, 'sales_choice', 'sourced', 'channels', jsonb_build_object('email', true, 'text', false), 'notify', true, 'book_now', true)) ->> 'booking_id')::uuid;
  insert into test.rq_ids values (p_key, v_id);
  return v_id;
end $$;

-- A expired, B then holds the car for overlapping dates
select test.r800_offer('r800A', 'ola.a@example.test', interval '30 days', '(289) 555-0871');
select app.void_rental_agreements(test.b('r800A'), 'The booking was not paid in time: the hold on the car ended');
update booking_offers set status = 'expired', responded_at = now() where booking_id = test.b('r800A') and status in ('sent', 'approved');
update bookings set status = 'expired', offer_expires_at = null where id = test.b('r800A');
select test.r800_offer('r800B', 'ola.b@example.test', interval '31 days', '(289) 555-0872');
insert into payments (booking_id, purpose, kind, amount_cents, status) values (test.b('r800B'), 'booking_total', 'charge', 1000, 'succeeded');

-- ---------------------------------------------------------------- 1. without the override: refused as before
select test.throws('no override: revive refused with the booking in the way',
  format($$select test.r800_do('r800_admin', 'booking_revive', jsonb_build_object('booking', %L))$$, test.b('r800A')), 'no longer available');

-- ---------------------------------------------------------------- 2. who may allow it, and the reason
select test.throws('customer service may not allow an overlap',
  format($$select test.r800_do('r800_cs', 'booking_overlap_allow', jsonb_build_object('booking', %L, 'reason', 'Both renters used the car'))$$, test.b('r800A')), 'Only an Admin');
select test.throws('staff may not revive with an overlap reason either',
  format($$select test.r800_do('r800_cs', 'booking_revive', jsonb_build_object('booking', %L, 'overlap_reason', 'Both renters used the car'))$$, test.b('r800A')), 'Only an Admin');
select test.throws('a free car has nothing to allow',
  format($$select test.r800_do('r800_admin', 'booking_overlap_allow', jsonb_build_object('booking', %L, 'reason', 'Both renters used the car'))$$, test.b('r800B')), 'nothing to allow');
select test.throws('a reason is required',
  format($$select test.r800_do('r800_admin', 'booking_overlap_allow', jsonb_build_object('booking', %L, 'reason', ' '))$$, test.b('r800A')), 'Say why');
select test.eq('refusals leave no override', (select overlap_override_at is null from bookings where id = test.b('r800A')), true);

-- ---------------------------------------------------------------- 3. revive with the override: both bookings stand
create temp table ov_r as select test.r800_do('r800_admin', 'booking_revive', jsonb_build_object('booking', test.b('r800A'),
  'overlap_reason', 'Both renters had the car on these days (real overlap)')) r;
select test.eq('revive with overlap_reason: allowed, reopened, the other booking untouched',
  (select (r ->> 'overlap_allowed') from ov_r) || '/' || (test.st('r800A') in ('pending_payment', 'confirmed')) || '/' || test.st('r800B'),
  'true/true/pending_payment');
select test.eq('the override keeps the Admin and the reason',
  (select (overlap_override_by = test.id('r800_admin'))::text || '/' || overlap_override_reason from bookings where id = test.b('r800A')),
  'true/Both renters had the car on these days (real overlap)');
select test.eq('another booking for those dates still sees the car as taken',
  app.vehicle_is_available(test.b('r800car'), (select pickup_at from bookings where id = test.b('r800B')), (select return_at from bookings where id = test.b('r800B')), null), false);
select test.eq('the override names the booking it was allowed to overlap',
  (select overlap_override_with = array[test.b('r800B')] from bookings where id = test.b('r800A')), true);
select test.eq('the booking with the override sees the car as free',
  app.vehicle_is_available(test.b('r800car'), (select pickup_at from bookings where id = test.b('r800A')), (select return_at from bookings where id = test.b('r800A')), test.b('r800A')), true);

-- ---------------------------------------------------------------- 4. shown on both, logged on both
select test.eq('the booking read shows the overlap on the booking with the override',
  (select (x ->> 'booking_number') || '/' || (x ->> 'override_here') from jsonb_array_elements(public.door(test.id('r800_admin'), 'aal2', 'admin_read', 'booking', jsonb_build_object('number', (select booking_number from bookings where id = test.b('r800A')))) -> 'overlaps') x),
  (select booking_number from bookings where id = test.b('r800B')) || '/true');
select test.eq('and on the other booking, with the reason',
  (select (x ->> 'booking_number') || '/' || (x ->> 'override_there') || '/' || (x ->> 'reason') from jsonb_array_elements(app.booking_overlaps(test.b('r800B'))) x),
  (select booking_number from bookings where id = test.b('r800A')) || '/true/Both renters had the car on these days (real overlap)');
select test.eq('an event on each booking names the other',
  (select count(*) from booking_events where booking_id = test.b('r800A') and note like '%allowed this booking to overlap ' || (select booking_number from bookings where id = test.b('r800B')) || '%')
  + (select count(*) from booking_events where booking_id = test.b('r800B') and note like '%allowed ' || (select booking_number from bookings where id = test.b('r800A')) || ' to overlap this booking%'), 2::bigint);

-- ---------------------------------------------------------------- 5. a third booking, the constraint, taking it off
select test.throws('a third booking for those dates is still refused (the car is taken)',
  $q$select test.r800_do('r800_admin', 'offer_create', jsonb_build_object('vehicle_id', test.b('r800car'),
  'pickup_at', (select pickup_at from bookings where id = test.b('r800A')) + interval '2 days', 'return_at', (select return_at from bookings where id = test.b('r800A')) + interval '2 days',
  'renter', jsonb_build_object('full_name', 'Cam Third', 'email', 'cam.third@example.test', 'mobile', '(289) 555-0873', 'date_of_birth', '1992-02-03'),
  'coverage_option', 1, 'sales_choice', 'sourced', 'channels', jsonb_build_object('email', true, 'text', false), 'notify', true, 'book_now', true))$q$);
insert into vehicle_calendar_blocks (vehicle_id, reason, starts_at, ends_at, note)
  select test.b('r800car'), 'service', return_at + interval '5 days', return_at + interval '6 days', 'OV7 service' from bookings where id = test.b('r800A');
select test.eq('the override leaves out only the allowed booking: a block after it still refuses longer dates',
  app.vehicle_is_available(test.b('r800car'), (select pickup_at from bookings where id = test.b('r800A')), (select return_at + interval '7 days' from bookings where id = test.b('r800A')), test.b('r800A')), false);
update vehicle_calendar_blocks set removed_at = now() where note = 'OV7 service';
-- the status flow wants signed agreements: triggers off for this one update (the exclusion constraint still runs)
set session_replication_role = replica;
update bookings set status = 'confirmed' where id in (test.b('r800A'), test.b('r800B'));
reset session_replication_role;
select test.eq('both confirmed on one car: the constraint leaves out the booking with the override',
  (select count(*) from bookings where id in (test.b('r800A'), test.b('r800B')) and status = 'confirmed'), 2::bigint);
select test.throws('the constraint still refuses two confirmed bookings without the override',
  format($$update bookings set overlap_override_at = null, overlap_override_by = null, overlap_override_reason = null where id = %L$$, test.b('r800A')), 'exclusion constraint');
select test.throws('the override cannot be taken off while the overlap stands',
  format($$select test.r800_do('r800_admin', 'booking_overlap_allow', jsonb_build_object('booking', %L, 'on', false))$$, test.b('r800A')), 'The override stays');
set session_replication_role = replica;
update bookings set status = 'cancelled' where id = test.b('r800B');
reset session_replication_role;
create temp table ov_off as select test.r800_do('r800_admin', 'booking_overlap_allow', jsonb_build_object('booking', test.b('r800A'), 'on', false)) r;
select test.eq('once the other booking is gone the Admin takes the override off, logged',
  (select r ->> 'on' from ov_off)
  || '/' || (select (overlap_override_at is null and overlap_override_with = '{}')::text from bookings where id = test.b('r800A'))
  || '/' || (select count(*) from booking_events where booking_id = test.b('r800A') and note like '%removed the overlap override%'), 'false/true/1');

-- ---------------------------------------------------------------- 5b. a revive refused later leaves no override (one transaction)
select test.r800_offer('r800D', 'ola.d@example.test', interval '70 days', '(289) 555-0874');
select app.void_rental_agreements(test.b('r800D'), 'The booking was not paid in time: the hold on the car ended');
update booking_offers set status = 'expired', responded_at = now() where booking_id = test.b('r800D') and status in ('sent', 'approved');
update bookings set status = 'expired', offer_expires_at = null where id = test.b('r800D');
select test.r800_offer('r800E', 'ola.e@example.test', interval '71 days', '(289) 555-0875');
select test.throws('a bad payment refuses the revive with the override',
  format($$select test.r800_do('r800_admin', 'booking_revive', jsonb_build_object('booking', %L, 'overlap_reason', 'Both renters had the car', 'payments', jsonb_build_array(jsonb_build_object('covers', 'rental', 'method', 'cash', 'amount_cents', 0))))$$, test.b('r800D')),
  'more than zero');
select test.eq('the refused revive left no override and the booking expired',
  (select (overlap_override_at is null)::text || '/' || status from bookings where id = test.b('r800D')), 'true/expired');

-- ---------------------------------------------------------------- 6. the connector tool
select test.eq('the connector tool allow_booking_overlap is the door action', app.api_action('allow_booking_overlap') ->> 'name', 'booking_overlap_allow');

-- ================================================================ REQ-838 (6263): mark the agreement signed from a screenshot (folded from 99_req838_mark_signed_screenshot.sql, test budget)

select test.mk_user('r838_admin', 'admin');
select test.mk_user('r838_cs', 'va', 'cs');
do $$
begin
  insert into test.rq_ids select 'r838car', (app.vehicle_add(test.id('r838_admin'), jsonb_build_object('supply_type', 'company', 'vin', '1XFCXMM0000006263',
    'plate', 'SS838', 'year', 2024, 'make', 'Kia', 'model', 'K5', 'rates', jsonb_build_object('daily', 10000, 'weekend', 10000, 'weekly', 70000, 'monthly', 300000, 'deposit', 30000))) ->> 'vehicle_id')::uuid;
end $$;
create function test.r838_do(p_user text, p jsonb) returns jsonb language sql as $$
  select public.door(test.id(p_user), 'aal2', 'ops_do', 'agreement_mark_signed_screenshot', p) $$;

do $$
declare v_id uuid;
begin
  v_id := (public.door(test.id('r838_admin'), 'aal2', 'ops_do', 'offer_create', jsonb_build_object('vehicle_id', test.b('r838car'),
    'pickup_at', date_trunc('hour', now()) + interval '8 days', 'return_at', date_trunc('hour', now()) + interval '11 days',
    'renter', jsonb_build_object('full_name', 'Sam Screenshot', 'email', 'sam.s@example.test', 'mobile', '(289) 555-0838', 'date_of_birth', '1990-05-06'),
    'coverage_option', 1, 'sales_choice', 'sourced', 'channels', jsonb_build_object('email', true, 'text', false), 'notify', true, 'book_now', true)) ->> 'booking_id')::uuid;
  insert into test.rq_ids values ('r838A', v_id);
end $$;
select app.open_rental_agreement(b.id, r.user_id, 'rental-v2-2026-10', repeat('d', 64), 'bookings/' || b.id || '/agreement-1-a.pdf')
  from bookings b join renters r on r.id = b.renter_id where b.id = test.b('r838A');

select test.throws('customer service does not mark an agreement signed from a screenshot',
  format($$select test.r838_do('r838_cs', jsonb_build_object('booking', %L, 'note', 'Shows the signed page',
    'evidence', jsonb_build_object('path', 'bookings/%s/signoff/%s.png', 'sha256', repeat('a', 64), 'mime', 'image/png')))$$, test.b('r838A'), test.b('r838A'), gen_random_uuid()),
  'Only an Admin');
select test.throws('a screenshot is required',
  format($$select test.r838_do('r838_admin', jsonb_build_object('booking', %L, 'note', 'Shows the signed page'))$$, test.b('r838A')), 'Attach the renter');
select test.throws('what the screenshot shows is required',
  format($$select test.r838_do('r838_admin', jsonb_build_object('booking', %L, 'evidence',
    jsonb_build_object('path', 'bookings/%s/signoff/%s.png', 'sha256', repeat('a', 64), 'mime', 'image/png')))$$, test.b('r838A'), test.b('r838A'), gen_random_uuid()), 'Write what the screenshot shows');

create temp table s838 as select test.r838_do('r838_admin', jsonb_build_object('booking', test.b('r838A'), 'note', 'Shows the signed agreement page on the renter''s phone',
  'evidence', jsonb_build_object('path', format('bookings/%s/signoff/%s.png', test.b('r838A'), gen_random_uuid()), 'sha256', repeat('b', 64), 'mime', 'image/png'))) r;
select test.eq('the renter''s signature is recorded with method staff_screenshot',
  (select method from signature_records where id = (select (r ->> 'signature_record_id')::uuid from s838)), 'staff_screenshot');
select test.eq('the agreement is signed', (select status from rental_agreements where booking_id = test.b('r838A') order by opened_at desc limit 1), 'signed');
select test.eq('the evidence is kept with who marked it',
  (select count(*) from agreement_signoff_evidence where booking_id = test.b('r838A') and marked_by = test.id('r838_admin')), 1::bigint);
select test.eq('the history says it was marked from a screenshot',
  (select count(*) from booking_events where booking_id = test.b('r838A') and note like '% marked the agreement signed from the renter''s screenshot%'), 1::bigint);
select test.eq('nothing goes to the renter',
  (select count(*) from notification_outbox where booking_id = test.b('r838A') and code in ('renter_agreement_signed', 'renter_agreement_ready') and status in ('queued', 'delayed', 'sent')), 0::bigint);
select test.throws('a second mark is refused',
  format($$select test.r838_do('r838_admin', jsonb_build_object('booking', %L, 'note', 'Again',
    'evidence', jsonb_build_object('path', 'bookings/%s/signoff/%s.png', 'sha256', repeat('c', 64), 'mime', 'image/png')))$$, test.b('r838A'), test.b('r838A'), gen_random_uuid()),
  'no open rental agreement');
