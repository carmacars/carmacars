-- 99: REQ-648 (migration 5611, with 2480, 2781 and 1702). An owner statement never shows a cancelled booking as "not yet
-- collected" (its line is only the charge kept); a booking hidden from the owner and a cancellation with nothing kept are
-- not on it; the approved statement is listed in the owner's portal. Fixtures start with "rq648"; every address is example.test.
select test.suite('99 REQ-648 owner statements: cancelled and hidden bookings');

select test.mk_user('rq648_admin', 'admin');
select test.mk_owner('rq648_olga');
select test.mk_vehicle('RQ648A', 'rq648_olga');
select test.mk_renter('rq648_r1', false); select test.mk_renter('rq648_r2', false); select test.mk_renter('rq648_r3', false); select test.mk_renter('rq648_r4', false);

-- K: cancelled; $300 paid and kept (no refund), $200 more of the trip never paid
select test.mk_booking('RQ648-K', 'RQ648A', 'rq648_r1', '2026-10-24 10:00', '2026-10-27 10:00', 'cancelled', 30000, 'standard', null, '2026-10-10 10:00');
select test.mk_line('RQ648-K', 'rental_charge', 20000, false);
insert into booking_cancellations (booking_id, received_at, cancelled_by, reason, channel, total_paid_cents)
values (test.id('booking:RQ648-K'), timestamp '2026-10-20 15:00' at time zone 'America/Toronto', 'renter', 'renter_request', 'email', 33900);
-- N: cancelled, nothing paid
select test.mk_booking('RQ648-N', 'RQ648A', 'rq648_r2', '2026-10-28 10:00', '2026-10-30 10:00', 'cancelled', 0, 'standard', null, '2026-10-10 10:00');
select test.mk_line('RQ648-N', 'rental_charge', 25000, false);
insert into booking_cancellations (booking_id, received_at, cancelled_by, reason, channel, total_paid_cents)
values (test.id('booking:RQ648-N'), timestamp '2026-10-21 15:00' at time zone 'America/Toronto', 'renter', 'renter_request', 'email', 0);
-- H: returned, kept off the owner's revenue and hidden from them (2371, 2480)
select test.mk_booking('RQ648-H', 'RQ648A', 'rq648_r3', '2026-10-15 10:00', '2026-10-18 10:00', 'closed', 30000);
update bookings set owner_revenue_excluded = true where id = test.id('booking:RQ648-H');
select app.compute_booking_split(test.id('booking:RQ648-H'));
-- U: an ordinary closed rental with an unpaid balance: still "not yet collected"
select test.mk_booking('RQ648-U', 'RQ648A', 'rq648_r4', '2026-10-10 10:00', '2026-10-12 10:00', 'closed', 20000);
select test.mk_line('RQ648-U', 'rental_charge', 10000, false);
select app.compute_booking_split(test.id('booking:RQ648-U'));

select app.build_owner_statement(test.id('owner:rq648_olga'), date '2026-10-01');
create temp view rq648_st as select * from owner_statements where owner_id = test.id('owner:rq648_olga') and status <> 'void' and statement_month = date '2026-10-01';
create function pg_temp.on_statement(p_booking text) returns boolean language sql as $$
  select exists (select 1 from owner_statement_lines l join rq648_st s on s.id = l.owner_statement_id where l.booking_id = test.id('booking:' || p_booking)) $$;
create function pg_temp.nc() returns jsonb language sql as $$ select app.owner_statement_not_collected((select id from rq648_st)) $$;

select test.ok('the cancellation with a kept charge is on the statement (the kept part)', pg_temp.on_statement('RQ648-K'));
select test.ok('the cancellation with nothing kept is not', not pg_temp.on_statement('RQ648-N'));
select test.ok('the booking hidden from the owner is not', not pg_temp.on_statement('RQ648-H'));
select test.ok('the cancelled booking is never "not yet collected"',
  not exists (select 1 from jsonb_array_elements(pg_temp.nc() -> 'bookings') x where x ->> 'booking_number' in ('RQ648-K', 'RQ648-N', 'RQ648-H')));
select test.ok('an ordinary rental with an unpaid balance still is', exists (select 1 from jsonb_array_elements(pg_temp.nc() -> 'bookings') x where x ->> 'booking_number' = 'RQ648-U'));
select test.eq('the line says only that amount',
  pg_temp.nc() ->> 'total_cents', (select x ->> 'cents' from jsonb_array_elements(pg_temp.nc() -> 'bookings') x where x ->> 'booking_number' = 'RQ648-U'));

-- approved: the owner's portal lists it, without the hidden or empty cancellation
update owner_statements set status = 'approved', approved_by = test.id('rq648_admin'), approved_at = now() where id = (select id from rq648_st);
select test.ok('the owner reads the approved statement in the portal',
  app.owner_portal_statement(test.id('rq648_olga'), (select id from rq648_st)) is not null);
select test.ok('and its lines name neither the hidden booking nor the empty cancellation',
  position('RQ648-H' in app.owner_portal_statement(test.id('rq648_olga'), (select id from rq648_st))::text) = 0
  and position('RQ648-N' in app.owner_portal_statement(test.id('rq648_olga'), (select id from rq648_st))::text) = 0);
