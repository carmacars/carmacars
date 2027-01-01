-- 99_r48_offer_holds: offers expire in 12 hours and never past 1 hour before pickup; an accepted offer not paid lapses
-- after its time (2961) and never holds the car: only money in does (7856). Fixtures start with "oh48".
select test.suite('99 r48 offer holds');
-- the unpaid bookings earlier suites left are not this suite's: the counts below are of its own (the whole-suite run holds many)
select app.expire_unpaid(now() + interval '1 year', true);

select test.mk_user('oh48_cs', 'va', 'cs');
select test.mk_user('oh48_admin', 'admin');
select test.mk_owner('oh48_own');
select test.mk_vehicle('OH48V', 'oh48_own');
select test.mk_vehicle('OH48W', 'oh48_own');
select test.mk_renter('oh48_ren');
update program_settings set offer_expiry_hours = 12, offer_cutoff_before_pickup_minutes = 60, offer_unpaid_hold_minutes = 120;

-- the settings and their defaults
select test.eq('defaults: an offer is open 48 hours (6408)',
  (select column_default from information_schema.columns where table_name = 'program_settings' and column_name = 'offer_expiry_hours'), '48');
select test.eq('defaults: never past 60 minutes before the pickup',
  (select column_default from information_schema.columns where table_name = 'program_settings' and column_name = 'offer_cutoff_before_pickup_minutes'), '60');
select test.eq('defaults: an accepted unpaid offer holds the car 2880 minutes (6408)',
  (select column_default from information_schema.columns where table_name = 'program_settings' and column_name = 'offer_unpaid_hold_minutes'), '2880');

-- requests, as staff answer them (Toronto wall clock)
create function pg_temp.req(p_number text, p_vehicle text, p_pickup timestamptz, p_days integer) returns uuid language sql as $$
  select test.mk_booking(p_number, p_vehicle, 'oh48_ren', to_char(p_pickup at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI'),
                         to_char((p_pickup + make_interval(days => p_days)) at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI'), 'requested') $$;
create function pg_temp.bk(p text) returns bookings language sql as $$ select * from bookings where booking_number = p $$;
-- accepted p_hours ago, and the accepted offer's own expiry already past (3420: the hold never ends before it)
create function pg_temp.aged(p text, p_hours integer) returns void language sql as $$
  alter table booking_offers disable trigger booking_offers_guard;
  update booking_offers o set sent_at = now() - make_interval(hours => p_hours + 1), expires_at = now() - interval '1 minute'
    from bookings b where b.booking_number = p and o.booking_id = b.id and o.version = b.current_offer_version;
  alter table booking_offers enable trigger booking_offers_guard;
  update bookings set offer_approved_at = now() - make_interval(hours => p_hours) where booking_number = p $$;

select pg_temp.req('OH4801', 'OH48V', date_trunc('hour', now()) + interval '5 days', 2);
select pg_temp.req('OH4802', 'OH48V', date_trunc('minute', now()) + interval '5 hours', 1);
select pg_temp.req('OH4803', 'OH48W', date_trunc('minute', now()) + interval '40 minutes', 1);
-- the fixtures' charge lines come with a paid charge: these renters have paid nothing yet
update payments set status = 'cancelled' where booking_id in (select id from bookings where booking_number like 'OH48%');
select app.send_offer(test.id('booking:OH4801'), test.id('oh48_cs'));
select app.send_offer(test.id('booking:OH4802'), test.id('oh48_cs'));
select app.send_offer(test.id('booking:OH4803'), test.id('oh48_cs'));

select test.ok('offer: open 12 hours when the pickup is days away',
  abs(extract(epoch from (pg_temp.bk('OH4801')).offer_expires_at - (now() + interval '12 hours'))) < 120);
-- 3420: a pickup within 24 hours: the default offer stays open until 2 hours after the pickup
select test.eq('offer: a pickup later today, open until 2 hours after the pickup',
  (pg_temp.bk('OH4802')).offer_expires_at, greatest((pg_temp.bk('OH4802')).pickup_at + interval '2 hours', (pg_temp.bk('OH4802')).offer_expires_at));
select test.eq('offer: a pickup within the hour, open until 2 hours after the pickup',
  (pg_temp.bk('OH4803')).offer_expires_at, greatest((pg_temp.bk('OH4803')).pickup_at + interval '2 hours', (pg_temp.bk('OH4803')).offer_expires_at));
-- 6408 (REQ-881): the pickup time passing does not close an open offer (the old rule is gone from expire_offers)
select test.ok('6408: expire_offers closes only on the offer''s own expiry', position('pickup_at <= p_now - interval ''2 hours'' and coalesce' in pg_get_functiondef('app.expire_offers(timestamptz)'::regprocedure)) = 0
  and position('offer_pickup_passed' in pg_get_functiondef('app.expire_offers(timestamptz)'::regprocedure)) > 0);
select test.ok('6510: offer_pickup_passed has a To do rule (expire_offers raises it)', exists (select 1 from task_rules where task_type = 'offer_pickup_passed'));
select set_config('request.jwt.claim.sub', test.id('oh48_admin')::text, false);
select test.eq('offer: the calendar shows an open offer as a hold until it expires',
  (select e ->> 'hold_until' from jsonb_array_elements(app.admin_calendar(now(), now() + interval '8 days') -> 'vehicles') v, jsonb_array_elements(v -> 'entries') e
    where e ->> 'booking_number' = 'OH4801')::timestamptz, (pg_temp.bk('OH4801')).offer_expires_at);
select set_config('request.jwt.claim.sub', '', false);
select test.ok('offer: an open offer does not block the car (the first to pay gets it)',
  app.vehicle_is_available(test.id('vehicle:OH48V'), (pg_temp.bk('OH4801')).pickup_at, (pg_temp.bk('OH4801')).return_at, null));

-- accepted, not paid: the car is NOT held (7856); the acceptance still lapses at its time
select app.approve_offer(test.id('booking:OH4801'), 1, test.id('oh48_ren'));
select test.eq('accepted: waiting for payment', (pg_temp.bk('OH4801')).status::text, 'pending_payment');
select test.eq('accepted (3420): the hold lasts until the offer''s own expiry (12 hours), not 2 hours',
  app.unpaid_hold_until(pg_temp.bk('OH4801')), (select o.expires_at from booking_offers o where o.booking_id = test.id('booking:OH4801') and o.version = 1));
select test.ok('7856: accepted and unpaid, the car stays available',
  app.vehicle_is_available(test.id('vehicle:OH48V'), (pg_temp.bk('OH4801')).pickup_at, (pg_temp.bk('OH4801')).return_at, null));
select set_config('request.jwt.claim.sub', test.id('oh48_admin')::text, false);
select test.eq('accepted: the calendar shows when the unpaid acceptance lapses',
  (select e ->> 'hold_until' from jsonb_array_elements(app.admin_calendar(now(), now() + interval '8 days') -> 'vehicles') v, jsonb_array_elements(v -> 'entries') e
    where e ->> 'booking_number' = 'OH4801')::timestamptz, app.unpaid_hold_until(pg_temp.bk('OH4801')));
select set_config('request.jwt.claim.sub', '', false);
select test.eq('accepted: nothing ends while the hold runs', app.expire_unpaid(now()), 0);

-- the time ran out (accepted 3 hours ago)
select pg_temp.aged('OH4801', 3);
select test.ok('hold over: the car is no longer held',
  app.vehicle_is_available(test.id('vehicle:OH48V'), (pg_temp.bk('OH4801')).pickup_at, (pg_temp.bk('OH4801')).return_at, null));
select test.ok('hold over: the public calendar shows the days free',
  not exists (select 1 from app.public_vehicle_calendar(test.id('vehicle:OH48V'), app.local_date(now()), app.local_date(now() + interval '10 days')) c
               where c.unavailable_from < (pg_temp.bk('OH4801')).return_at and c.unavailable_to > (pg_temp.bk('OH4801')).pickup_at));
delete from job_runs where job_name = 'offers-expire';
select test.eq('the offers job ends the hold', app.job_offers_expire(now()), 'succeeded');
select test.eq('the job records the holds ended', (select summary ->> 'holds_ended' from job_runs where job_name = 'offers-expire' order by started_at desc limit 1), '1');
select test.eq('still free: a fresh offer at the same price (version 2)',
  (select b.status::text || '/' || b.current_offer_version || '/' || (b.offer_approved_at is null)::text from bookings b where b.booking_number = 'OH4801'), 'offered/2/true');
select test.eq('still free: the same total as the accepted offer',
  (select o2.total_cents = o1.total_cents from booking_offers o1, booking_offers o2
    where o1.booking_id = test.id('booking:OH4801') and o1.version = 1 and o2.booking_id = o1.booking_id and o2.version = 2), true);
select test.ok('still free: the renter is texted the link to pay',
  exists (select 1 from phone_outbox x where x.booking_id = test.id('booking:OH4801') and x.dedupe_key = 'unpaid_reopen:' || test.id('booking:OH4801') || ':v2'
           and x.body like '%is still available. First to pay gets it%'));
select test.ok('still free: the booking history says why',
  exists (select 1 from booking_events e where e.booking_id = test.id('booking:OH4801') and e.kind = 'reopened' and e.note like 'Not paid within 120 minutes%'));
select test.ok('still free: the fresh offer never passes the cut-off before the pickup',
  (pg_temp.bk('OH4801')).offer_expires_at <= (pg_temp.bk('OH4801')).pickup_at - interval '1 hour');

-- the pickup too close to offer again: the booking expires
select app.approve_offer(test.id('booking:OH4803'), 1, test.id('oh48_ren'));
select pg_temp.aged('OH4803', 25);
select test.eq('pickup too close: the hold ends and the booking expires', (select app.expire_unpaid(now())), 1);
select test.eq('pickup too close: expired', (pg_temp.bk('OH4803')).status::text, 'expired');
select test.ok('pickup too close: logged with the reason',
  exists (select 1 from booking_events e where e.booking_id = test.id('booking:OH4803') and e.kind = 'offer_expired' and e.to_status = 'expired' and e.note like 'Not paid within%'));
select test.ok('expired: never blocks the car',
  app.vehicle_is_available(test.id('vehicle:OH48W'), (pg_temp.bk('OH4803')).pickup_at, (pg_temp.bk('OH4803')).return_at, null));

-- not touched: a booking with a payment in, an offline payment
select pg_temp.req('OH4804', 'OH48W', date_trunc('hour', now()) + interval '9 days', 2);
update payments set status = 'cancelled' where booking_id = test.id('booking:OH4804');
select app.send_offer(test.id('booking:OH4804'), test.id('oh48_cs'));
select app.approve_offer(test.id('booking:OH4804'), 1, test.id('oh48_ren'));
update bookings set offer_approved_at = now() - interval '3 hours' where booking_number = 'OH4804';
insert into payments (booking_id, purpose, kind, amount_cents, status) values (test.id('booking:OH4804'), 'booking_total', 'charge', 1000, 'succeeded');
select test.eq('paid in: no hold limit', app.unpaid_hold_until(pg_temp.bk('OH4804')), null::timestamptz);
select pg_temp.req('OH4805', 'OH48W', date_trunc('hour', now()) + interval '14 days', 2);
update payments set status = 'cancelled' where booking_id = test.id('booking:OH4805');
select app.send_offer(test.id('booking:OH4805'), test.id('oh48_cs'));
select app.approve_offer(test.id('booking:OH4805'), 1, test.id('oh48_ren'));
select pg_temp.aged('OH4805', 3);
select test.eq('by card, accepted 3 hours ago: the hold is over', app.unpaid_hold_over(pg_temp.bk('OH4805')), true);
update program_settings set offer_unpaid_hold_minutes = 0;
select test.eq('setting 0: no limit', app.unpaid_hold_until(pg_temp.bk('OH4805')), null::timestamptz);
update program_settings set offer_unpaid_hold_minutes = 120;
select test.eq('only the bookings whose hold ran out are touched', app.expire_unpaid(now()), 1);
select test.eq('the paid one still waits for its signature', (pg_temp.bk('OH4804')).status::text, 'pending_payment');

-- the one-time sweep: an accepted booking whose dates are past and nothing paid expires quietly
select test.mk_booking('OH4806', 'OH48W', 'oh48_ren', '2026-01-10 10:00', '2026-01-12 10:00', 'pending_payment');
update bookings set rental_pay_method = 'e_transfer' where booking_number = 'OH4806';
update payments set status = 'cancelled' where booking_id = test.id('booking:OH4806');
select test.eq('job: an offline payment is not timed', app.expire_unpaid(now()), 0);
select test.eq('sweep: past and never paid, it expires', app.expire_unpaid(now(), true), 1);
select test.ok('sweep: logged in the booking history without telling the renter',
  (pg_temp.bk('OH4806')).status = 'expired'
  and exists (select 1 from booking_events e where e.booking_id = test.id('booking:OH4806') and e.kind = 'adjusted' and e.to_status = 'expired')
  and not exists (select 1 from booking_events e where e.booking_id = test.id('booking:OH4806') and e.kind = 'offer_expired'));


-- 7856 (the owner, Dec 26): an offer out, accepted or not, never makes the car unavailable; the payment coming in does
select test.mk_vehicle('OH48X', 'oh48_own');
select pg_temp.req('OH4807', 'OH48X', date_trunc('hour', now()) + interval '20 days', 2);
select pg_temp.req('OH4808', 'OH48X', date_trunc('hour', now()) + interval '20 days', 2);
update payments set status = 'cancelled' where booking_id in (test.id('booking:OH4807'), test.id('booking:OH4808'));
select app.send_offer(test.id('booking:OH4807'), test.id('oh48_cs'));
select app.send_offer(test.id('booking:OH4808'), test.id('oh48_cs'));
select app.approve_offer(test.id('booking:OH4807'), 1, test.id('oh48_ren'));
select test.eq('7856: accepting one offer leaves the other offer out', (pg_temp.bk('OH4808')).status::text, 'offered');
select test.ok('7856: accepted and unpaid, the car is available',
  app.vehicle_is_available(test.id('vehicle:OH48X'), (pg_temp.bk('OH4807')).pickup_at, (pg_temp.bk('OH4807')).return_at, null));
select test.ok('7856: accepted and unpaid, the linked calendars and the owner see the car free',
  app.owner_booking_blocked(test.id('vehicle:OH48X'), (pg_temp.bk('OH4807')).pickup_at, (pg_temp.bk('OH4807')).return_at) is null);
select app.approve_offer(test.id('booking:OH4808'), 1, test.id('oh48_ren'));
select test.eq('7856: a second renter can accept while the first has not paid', (pg_temp.bk('OH4808')).status::text, 'pending_payment');
insert into payments (booking_id, purpose, kind, amount_cents, status) values (test.id('booking:OH4808'), 'booking_total', 'charge', 1000, 'succeeded');
select test.ok('7856: the payment came in: the car is taken',
  not app.vehicle_is_available(test.id('vehicle:OH48X'), (pg_temp.bk('OH4807')).pickup_at, (pg_temp.bk('OH4807')).return_at, test.id('booking:OH4807')));
-- both have money: only the first takes the car, so it can still be confirmed (no deadlock); a pay link of the other is refused
insert into payments (booking_id, purpose, kind, amount_cents, status, created_at) values (test.id('booking:OH4807'), 'booking_total', 'charge', 500, 'succeeded', now() + interval '1 minute');
select test.ok('7856: the later money does not block the first payer',
  app.vehicle_is_available(test.id('vehicle:OH48X'), (pg_temp.bk('OH4808')).pickup_at, (pg_temp.bk('OH4808')).return_at, test.id('booking:OH4808')));
select test.ok('7856: the first payer blocks the later one',
  not app.vehicle_is_available(test.id('vehicle:OH48X'), (pg_temp.bk('OH4807')).pickup_at, (pg_temp.bk('OH4807')).return_at, test.id('booking:OH4807')));
select test.eq('7856: the paid booking has no lapse time on the calendar', app.booking_hold_until(pg_temp.bk('OH4808')), null::timestamptz);

-- two renters on a pay link seconds apart: the first claims the car, the second is refused before the charge
select test.mk_vehicle('OH48Y', 'oh48_own');
select pg_temp.req('OH4809', 'OH48Y', date_trunc('hour', now()) + interval '30 days', 2);
select pg_temp.req('OH4810', 'OH48Y', date_trunc('hour', now()) + interval '30 days', 2);
update payments set status = 'cancelled' where booking_id in (test.id('booking:OH4809'), test.id('booking:OH4810'));
select app.send_offer(test.id('booking:OH4809'), test.id('oh48_cs'));
select app.send_offer(test.id('booking:OH4810'), test.id('oh48_cs'));
select app.approve_offer(test.id('booking:OH4809'), 1, test.id('oh48_ren'));
select app.approve_offer(test.id('booking:OH4810'), 1, test.id('oh48_ren'));
insert into payment_requests (booking_id, kind, covers, amount_cents, token_sha256, channel, expires_at)
select test.id('booking:' || n), 'charge', 'rental', 100, encode(sha256(n::bytea), 'hex'), 'link', now() + interval '1 day' from unnest(array['OH4809', 'OH4810']) n;
select test.eq('7856: the first pay link may be captured',
  public.server_payreq_still_owed((select id from payment_requests where booking_id = test.id('booking:OH4809'))) ->> 'ok', 'true');
select test.eq('7856: the second, seconds later, is refused before the charge',
  public.server_payreq_still_owed((select id from payment_requests where booking_id = test.id('booking:OH4810'))) ->> 'ok', 'false');
-- money landing on a booking that was pushed back is told to a person
update bookings set status = 'requested' where booking_number = 'OH4807';
insert into payments (booking_id, purpose, kind, amount_cents, status) values (test.id('booking:OH4807'), 'booking_total', 'charge', 700, 'succeeded');
select test.ok('7856: a payment with no car raises an urgent To do',
  exists (select 1 from tasks where booking_id = test.id('booking:OH4807') and title = 'Paid, no car: OH4807' and priority = 'urgent'));

-- two paid bookings one hour apart (inside the turnaround) never block each other: the first money wins
select test.mk_vehicle('OH48Z', 'oh48_own');
update vehicles set turnaround_block_minutes = 120 where id = test.id('vehicle:OH48Z');
select pg_temp.req('OH4811', 'OH48Z', date_trunc('hour', now()) + interval '40 days', 1);
select pg_temp.req('OH4812', 'OH48Z', date_trunc('hour', now()) + interval '41 days 1 hour', 1);
update payments set status = 'cancelled' where booking_id in (test.id('booking:OH4811'), test.id('booking:OH4812'));
select app.send_offer(test.id('booking:OH4811'), test.id('oh48_cs'));
select app.send_offer(test.id('booking:OH4812'), test.id('oh48_cs'));
select app.approve_offer(test.id('booking:OH4811'), 1, test.id('oh48_ren'));
select app.approve_offer(test.id('booking:OH4812'), 1, test.id('oh48_ren'));
-- a renter saying the e-Transfer is sent is not money
alter table etransfer_reports drop constraint etransfer_reports_proof;  -- this file's copy only: no screenshot here
insert into etransfer_reports (booking_id, amount_cents, covers, status, reported_by)
values (test.id('booking:OH4812'), 1000, 'rental', 'open', test.id('oh48_ren'));
select test.eq('7856: a reported e-Transfer does not take the car', app.unpaid_hold_over(pg_temp.bk('OH4812')), true);
insert into payments (booking_id, purpose, kind, amount_cents, status) values (test.id('booking:OH4811'), 'booking_total', 'charge', 500, 'succeeded');
insert into payments (booking_id, purpose, kind, amount_cents, status, created_at) values (test.id('booking:OH4812'), 'booking_total', 'charge', 500, 'succeeded', now() + interval '1 minute');
select test.ok('7856: inside the turnaround, the first payer can still be confirmed',
  app.vehicle_is_available(test.id('vehicle:OH48Z'), (pg_temp.bk('OH4811')).pickup_at, (pg_temp.bk('OH4811')).return_at, test.id('booking:OH4811')));
select test.ok('7856: and the later one is refused',
  not app.vehicle_is_available(test.id('vehicle:OH48Z'), (pg_temp.bk('OH4812')).pickup_at, (pg_temp.bk('OH4812')).return_at, test.id('booking:OH4812')));
select test.ok('7856: a payment locks the car before the booking',
  position('for no key update' in pg_get_functiondef('app.record_booking_payment(uuid, jsonb)'::regprocedure)) > 0
  and position('for no key update' in pg_get_functiondef('public.server_payreq_settle(uuid, jsonb)'::regprocedure)) > 0
  and position('for no key update' in pg_get_functiondef('app.record_booking_payment(uuid, jsonb, bigint, integer, jsonb, text, uuid)'::regprocedure)) > 0);
select test.ok('7856: an unpaid booking is not called a double booking',
  position('app.unpaid_hold_over(b) then ''offered''' in pg_get_functiondef('app.calendar_conflicts_check(uuid, timestamptz)'::regprocedure)) > 0);

-- 7878: money on a cancelled booking is told to a person; the other payment paths take the car first
update bookings set status = 'cancelled' where booking_number = 'OH4809';
insert into payments (booking_id, purpose, kind, amount_cents, status) values (test.id('booking:OH4809'), 'booking_total', 'charge', 800, 'succeeded');
select test.ok('7878: a payment on a cancelled booking raises an urgent To do',
  exists (select 1 from tasks where booking_id = test.id('booking:OH4809') and title = 'Paid, no car: OH4809' and priority = 'urgent'));
select test.ok('7878: revive, reopen for edit and record a card payment lock the car',
  (select bool_and(position('for no key update' in pg_get_functiondef(f::regprocedure)) > 0)
     from unnest(array['app.booking_revive(uuid, jsonb)', 'app.offer_reopen_for_edit(uuid, uuid, boolean)', 'app.record_card_payment(uuid, jsonb)']) f));
