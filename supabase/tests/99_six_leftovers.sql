-- 99: six leftover queue items. REQ-190 a confirmed booking with no payment and no pickup stays booked (calendar, the car's
-- availability) and shows on the staff Today board with two open steps (migration 5920); REQ-294 a pickup whose renter
-- identity is not verified is listed as a check and an Admin overrides it with a reason (handover checks at handover, not
-- before payment); REQ-515 a renter checks in after the trip has started and the photos join the pickup report.
-- REQ-360 (5921): staff and Admin let a renter sign without the agreement blanks.
-- Fixtures start with "sw6" and "SW6". Its own cars and bookings only; it changes no setting.
select test.suite('99 six leftovers');

select test.mk_user('sw6_admin', 'admin');
select test.mk_user('sw6_fleet', 'va', 'fleet');
select test.mk_user('sw6_fin', 'va', 'finance');
select test.mk_owner('sw6_o');
select test.mk_vehicle('SW6A', 'sw6_o');
select test.mk_vehicle('SW6B', 'sw6_o');
select test.mk_vehicle('SW6C', 'sw6_o');
select test.mk_vehicle('SW6D', 'sw6_o');
select test.mk_renter('sw6_r');
create function test.sw6_at(p_hours int) returns text language sql as $$
  select to_char((now() + make_interval(hours => p_hours)) at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI') $$;
create function test.sw6_row(p_user text, p_number text) returns jsonb language sql stable as $$
  select x from jsonb_array_elements(app.today_board(test.id(p_user))) x where x ->> 'booking_number' = p_number $$;

-- ================================================================ REQ-190: booked, with two open steps
select test.mk_booking('CC-SW6-1', 'SW6A', 'sw6_r', test.sw6_at(20), test.sw6_at(92), 'confirmed');
-- the booking as it comes through: confirmed, nothing paid and nothing picked up
update payments set status = 'failed' where booking_id = test.id('booking:CC-SW6-1');
select test.ok('190: the confirmed booking blocks its car''s calendar', (select blocks_calendar from bookings where id = test.id('booking:CC-SW6-1')));
select test.ok('190: the car is not available for its dates', not app.vehicle_is_available(test.id('vehicle:SW6A'), now() + interval '21 hours', now() + interval '30 hours'));
select test.eq('190: the board shows it with the payment and the pickup open',
  (select (x ->> 'payment_open') || '/' || (x ->> 'pickup_open') || '/' || (x ->> 'blocks_calendar') from (select test.sw6_row('sw6_fleet', 'CC-SW6-1') x) t), 'true/true/true');
select test.ok('190: the payment due is the booking''s total', (test.sw6_row('sw6_fleet', 'CC-SW6-1') ->> 'due_cents')::bigint = (select total_due_at_booking_cents from bookings where id = test.id('booking:CC-SW6-1')));
select test.ok('190: Admin sees it too', test.sw6_row('sw6_admin', 'CC-SW6-1') is not null);
select test.eq('190: Finance does not check cars out: an empty board', app.today_board(test.id('sw6_fin')), '[]'::jsonb);
-- the payment is recorded: that step closes, the pickup stays open and the booking stays on the board
insert into payments (booking_id, renter_id, purpose, kind, method, amount_cents, status, processed_at)
select b.id, b.renter_id, 'booking_total', 'charge', 'card', b.total_due_at_booking_cents, 'succeeded', now() from bookings b where b.id = test.id('booking:CC-SW6-1');
select test.eq('190: payment recorded closes its step only',
  (select (x ->> 'payment_open') || '/' || (x ->> 'pickup_open') from (select test.sw6_row('sw6_fleet', 'CC-SW6-1') x) t), 'false/true');
-- the pickup is recorded (on rent): it leaves the board
select test.mk_booking('CC-SW6-2', 'SW6B', 'sw6_r', test.sw6_at(-5), test.sw6_at(60), 'on_rent');
select test.ok('190: a booking already on rent is not on the board', test.sw6_row('sw6_fleet', 'CC-SW6-2') is null);
select test.mk_booking('CC-SW6-3', 'SW6C', 'sw6_r', test.sw6_at(24 * 9), test.sw6_at(24 * 11), 'confirmed');
select test.ok('190: a pickup more than 3 days away is not on the board yet', test.sw6_row('sw6_fleet', 'CC-SW6-3') is null);
select test.throws('190: the server read is for the server role only', $$set local role authenticated; select public.server_today_board(null)$$, 'permission denied');
reset role;

-- ================================================================ REQ-294: the identity check waits for the handover, with an Admin override and a reason
select test.mk_booking('CC-SW6-4', 'SW6C', 'sw6_r', test.sw6_at(-2), test.sw6_at(70), 'confirmed');
delete from booking_drivers where booking_id = test.id('booking:CC-SW6-4');
select test.ok('294: the pickup lists the identity check in words',
  (select x ->> 'label' from jsonb_array_elements(app.handover_blockers(test.id('sw6_admin'), test.id('booking:CC-SW6-4'), 'pickup')) x where x ->> 'code' = 'identity') like '%licence or identity is not verified%');
select test.throws('294: the override asks for the reason',
  format($$select app.door(%L, 'aal2', 'ops_do', 'handover_override', %L)$$, test.id('sw6_admin'), jsonb_build_object('booking', 'CC-SW6-4', 'kind', 'pickup', 'reason', 'no')), 'Say why');
create temp table sw6_o1 as select app.door(test.id('sw6_admin'), 'aal2', 'ops_do', 'handover_override',
  jsonb_build_object('booking', 'CC-SW6-4', 'kind', 'pickup', 'at', now() - interval '90 minutes', 'reason', 'Renter at the lot, licence checked in person')) r;
select test.eq('294: an Admin override records the pickup', (select status::text from bookings where id = test.id('booking:CC-SW6-4')), 'on_rent');
select test.ok('294: the override lists the identity check and keeps the reason', exists (select 1 from booking_overrides where booking_id = test.id('booking:CC-SW6-4')
  and 'identity' = any (checks) and status = 'used' and reason = 'Renter at the lot, licence checked in person'));

-- ================================================================ REQ-515: a renter checks in after the trip has started
select test.mk_booking('CC-SW6-5', 'SW6D', 'sw6_r', test.sw6_at(-30), test.sw6_at(40), 'on_rent');
insert into condition_reports (booking_id, vehicle_id, kind, performed_at, completed_at)
select b.id, b.vehicle_id, 'pickup', b.pickup_at, b.pickup_at from bookings b where b.id = test.id('booking:CC-SW6-5');
create temp table sw6_ph as select jsonb_build_array(
  jsonb_build_object('bucket', 'condition-photos', 'angle', 'front', 'path', 'bookings/' || test.id('booking:CC-SW6-5') || '/self-pickup/' || gen_random_uuid() || '.jpg'),
  jsonb_build_object('bucket', 'condition-photos', 'angle', 'rear', 'path', 'bookings/' || test.id('booking:CC-SW6-5') || '/self-pickup/' || gen_random_uuid() || '.jpg')) p;
create temp table sw6_s1 as select public.server_self_handover_submit(test.id('sw6_r'), jsonb_build_object('booking', 'CC-SW6-5', 'kind', 'pickup', 'odometer_km', 12000, 'fuel_pct', 80,
  'photos', (select p from sw6_ph))) r;
select test.eq('515: the check-in after the trip started is applied, the booking stays on rent', (select (r ->> 'status') || '/' || (r ->> 'booking_status') from sw6_s1), 'applied/on_rent');
select test.eq('515: both photos joined the pickup report', (select count(*)::int from condition_report_photos p join condition_reports c on c.id = p.condition_report_id
  where c.booking_id = test.id('booking:CC-SW6-5') and c.kind = 'pickup'), 2);
select test.eq('515: the readings join the report', (select odometer_km || '/' || fuel_pct from condition_reports where booking_id = test.id('booking:CC-SW6-5') and kind = 'pickup'), '12000/80');
select test.ok('515: the booking history says the renter added it', exists (select 1 from booking_events where booking_id = test.id('booking:CC-SW6-5') and note like '%added their own check-in%'));
select test.throws('515: another renter cannot add to this booking''s report',
  format($$select public.server_self_handover_submit(%L, %L)$$, test.id('sw6_fleet'), jsonb_build_object('booking', 'CC-SW6-5', 'kind', 'pickup', 'photos', '[]'::jsonb)), 'Booking not found');

-- ================================================================ REQ-360 (5921): staff and Admin let a renter sign without the blanks
select test.ok('360: the renter''s missing address stops the signature',
  public.renter_sign_stop(test.id('booking:CC-SW6-1'), test.id('sw6_r')) @> '[{"key": "renter.address"}]');
select test.throws('360: Finance does not override the agreement check',
  format($$select app.agreement_override(%L, %L)$$, test.id('sw6_fin'), jsonb_build_object('booking', test.id('booking:CC-SW6-1'), 'reason', 'Renter will add it at pickup')), 'Only an Admin or the staff');
select test.throws('360: the override asks for a reason',
  format($$select app.agreement_override(%L, %L)$$, test.id('sw6_fleet'), jsonb_build_object('booking', test.id('booking:CC-SW6-1'), 'reason', 'no')), 'Say why');
select app.agreement_override(test.id('sw6_fleet'), jsonb_build_object('booking', test.id('booking:CC-SW6-1'), 'reason', 'Renter will add it at pickup'));
select test.eq('360: after a staff override nothing the renter fills stops the signature', public.renter_sign_stop(test.id('booking:CC-SW6-1'), test.id('sw6_r')), '[]'::jsonb);
select test.ok('360: the override is in the booking history with its reason', exists (select 1 from booking_events where booking_id = test.id('booking:CC-SW6-1') and kind = 'agreement_override' and note like '%Renter will add it at pickup%'));
select test.ok('360: the Agreement card offers the override to staff who check cars out', (app.agreement_state(test.id('sw6_fleet'), test.id('booking:CC-SW6-1')) ->> 'can_override')::boolean);
select test.ok('360: and not to Finance', not (app.agreement_state(test.id('sw6_fin'), test.id('booking:CC-SW6-1')) ->> 'can_override')::boolean);
