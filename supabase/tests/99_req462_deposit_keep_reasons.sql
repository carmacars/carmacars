-- REQ-462: keeping the whole deposit needs a reason from a list (Other needs words), and the mileage overage is billed to
-- the booking it came from (migration 5802). Fixtures start with "r462" and "R462-".
select test.suite('99 req462 deposit keep reasons');
grant usage on schema test to service_role;
grant execute on all functions in schema test to authenticated, anon, service_role;

select test.mk_user('r462_admin', 'admin');
select test.mk_owner('r462_o');
select test.mk_vehicle('R462A', 'r462_o'); select test.mk_vehicle('R462B', 'r462_o');
select test.mk_renter('r462_r1'); select test.mk_renter('r462_r2');

create function test.r462_local(p_days numeric) returns text language sql stable as $$
  select to_char((now() at time zone 'America/Toronto')::date + floor(p_days)::int, 'YYYY-MM-DD') || ' 10:00' $$;
create function test.r462_b(p text) returns uuid language sql stable as $$ select test.id('booking:' || p) $$;
-- a returned booking with a card hold of $1,000 captured, and the Check-in statement
create function test.r462_ready(p text, p_vehicle text, p_renter text) returns void language plpgsql as $$
declare v_pay uuid := test.id('hold:' || p); v_st uuid := gen_random_uuid();
begin
  perform test.mk_booking(p, p_vehicle, p_renter, test.r462_local(-6), test.r462_local(-3), 'returned', null, 'standard', null, null, test.r462_local(-3));
  insert into payments (id, booking_id, renter_id, purpose, kind, method, amount_cents, status, processed_at)
  select v_pay, b.id, b.renter_id, 'deposit', 'hold', 'card', 100000, 'authorized', now() - interval '5 days' from bookings b where b.id = test.r462_b(p);
  insert into payment_processor_details (payment_id, processor, processor_payment_id) values (v_pay, 'stripe', 'pi_' || p);
  insert into deposits (booking_id, amount_cents, method, status, hold_payment_id, taken_at, hold_expires_at, captured_cents)
  values (test.r462_b(p), 100000, 'card_hold', 'captured', v_pay, now() - interval '5 days', now() + interval '1 day', 100000);
  update payments set status = 'succeeded' where id = v_pay;
  insert into booking_statements (id, booking_id, statement_number, kind, issued_at) values (v_st, test.r462_b(p), 'RS-' || p, 'check_in', now() - interval '1 hour');
end $$;
select test.r462_ready('R462-1', 'R462A', 'r462_r1');
select test.r462_ready('R462-2', 'R462A', 'r462_r1');
select test.r462_ready('R462-3', 'R462A', 'r462_r1');

-- ================================================================ 1. the list
select test.eq('the list: eight reasons, Other last',
  (select string_agg(x ->> 'code', ' ' order by n) from jsonb_array_elements(app.deposit_keep_reasons()) with ordinality t(x, n)),
  'damage cleaning smoking missing_item mileage_overage fuel tolls_tickets other');

-- ================================================================ 2. the keep action refuses without a reason
select test.throws('no reason: refused',
  format($$select app.door(%L, 'aal2', 'ops_do', 'deposit_keep_whole', jsonb_build_object('booking', 'R462-1', 'photos', '["P1"]'::jsonb))$$, test.id('r462_admin')), 'Choose why');
select test.throws('free text without a code: refused',
  format($$select app.door(%L, 'aal2', 'ops_do', 'deposit_keep_whole', jsonb_build_object('booking', 'R462-1', 'reason', 'Dent in the rear door', 'photos', '["P1"]'::jsonb))$$, test.id('r462_admin')), 'Choose why');
select test.throws('a code that is not in the list: refused',
  format($$select app.door(%L, 'aal2', 'ops_do', 'deposit_keep_whole', jsonb_build_object('booking', 'R462-1', 'reason_code', 'because', 'photos', '["P1"]'::jsonb))$$, test.id('r462_admin')), 'Choose why');
select test.throws('Other without words: refused',
  format($$select app.door(%L, 'aal2', 'ops_do', 'deposit_keep_whole', jsonb_build_object('booking', 'R462-1', 'reason_code', 'other', 'photos', '["P1"]'::jsonb))$$, test.id('r462_admin')), 'other reason');
select test.eq('nothing was kept by the refusals',
  (select count(*) from booking_line_items where booking_id = test.r462_b('R462-1') and charge_type = 'damage_at_cost'), 0::bigint);

-- ================================================================ 3. a listed reason, and Other with words
create temp table r462_k1 as select app.door(test.id('r462_admin'), 'aal2', 'ops_do', 'deposit_keep_whole',
  jsonb_build_object('booking', 'R462-2', 'reason_code', 'cleaning', 'reason_detail', 'Pet hair on every seat', 'photos', '["Return photo 4"]'::jsonb)) r;
select test.eq('a listed reason: the whole deposit is kept, the line says the reason and keeps the code',
  (select amount_cents || '/' || description || '/' || (supporting_refs ->> 'reason_code') from booking_line_items where booking_id = test.r462_b('R462-2') and charge_type = 'damage_at_cost'),
  '100000/Cleaning needed: Pet hair on every seat/cleaning');
select test.eq('the renter''s charge event carries the reason from the start (not Damage: and the label)',
  (select (e.payload ->> 'description') || '/' || (e.payload ->> 'reason') from app_events e
    where e.code = 'renter_extra_charge' and e.payload ->> 'booking_id' = test.r462_b('R462-2')::text),
  'Cleaning needed: Pet hair on every seat/Cleaning needed: Pet hair on every seat');
select test.eq('the booking''s history names the reason of the charge, never Damage: for a cleaning',
  (select count(*) from booking_events e where e.booking_id = test.r462_b('R462-2') and e.note like '%Damage: Cleaning%'), 0::bigint);
create temp table r462_k2 as select app.door(test.id('r462_admin'), 'aal2', 'ops_do', 'deposit_keep_whole',
  jsonb_build_object('booking', 'R462-3', 'reason_code', 'other', 'reason_detail', 'Roof rack not returned', 'photos', '["Return photo 9"]'::jsonb)) r;
select test.eq('Other with words: the words are the reason',
  (select description || '/' || (supporting_refs ->> 'reason_code') from booking_line_items where booking_id = test.r462_b('R462-3') and charge_type = 'damage_at_cost'),
  'Other: Roof rack not returned/other');

-- ================================================================ 4. mileage overage is billed to the booking it came from
-- two returned rentals of the same car, 100 km a day included: 450 km driven on one, 250 km on the other
select test.mk_booking('R462-M1', 'R462B', 'r462_r1', test.r462_local(-12), test.r462_local(-9), 'returned', null, 'standard', null, null, test.r462_local(-9));
select test.mk_booking('R462-M2', 'R462B', 'r462_r2', test.r462_local(-8), test.r462_local(-5), 'returned', null, 'standard', null, null, test.r462_local(-5));
set session_replication_role = replica;
update bookings set odometer_out_km = 10000, odometer_in_km = 10450, km_allowance_per_day = 100, km_allowance_total = 100 * billable_days, overage_cents_per_km = 35, fuel_out_pct = 100, fuel_in_pct = 100, minutes_late = 0
 where booking_number = 'R462-M1';
update bookings set odometer_out_km = 10450, odometer_in_km = 10700, km_allowance_per_day = 100, km_allowance_total = 100 * billable_days, overage_cents_per_km = 35, fuel_out_pct = 100, fuel_in_pct = 100, minutes_late = 0
 where booking_number = 'R462-M2';
set session_replication_role = origin;
select app.assess_check_in(test.r462_b('R462-M1'), '{}', test.id('r462_admin'));
select app.assess_check_in(test.r462_b('R462-M2'), '{}', test.id('r462_admin'));
select test.eq('the booking over its allowance is billed (450 km driven, 300 included) 150 km x $0.35 = $52.50, to itself',
  (select amount_cents || '/' || charged_to_renter from booking_line_items where booking_id = test.r462_b('R462-M1') and assessment_key = 'mileage_overage' and voided_at is null), '5250/true');
select test.eq('the booking inside its allowance is billed nothing: the first renter''s overage is not carried over',
  (select coalesce(sum(amount_cents), 0) from booking_line_items where booking_id = test.r462_b('R462-M2') and assessment_key = 'mileage_overage' and voided_at is null), 0::bigint);
select test.eq('each overage line sits on one booking only',
  (select count(distinct booking_id) from booking_line_items where assessment_key = 'mileage_overage' and amount_cents > 0 and booking_id in (test.r462_b('R462-M1'), test.r462_b('R462-M2'))), 1::bigint);
