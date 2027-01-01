-- 99: REQ-293 (5473, Nov 29): "When swapping a car, u should be able to keep the same price or adjust the price."
-- Change the car before pickup: Keep the same price (the default) leaves the rental, the Protection Plan and the total as
-- booked; Adjust the price takes the new car's rate sheet or a typed rental; the preview is the change rolled back; the
-- audit log, the history and the renter's change record say which; a lower price only prepares the refund for approval
-- and its To do. The Edit booking car change keeps the price too. Fixtures "sw293".
select test.suite('99 REQ-293: a car swap keeps the same price or adjusts it, previewed, logged, the renter told, no automatic refund');
select set_config('app.paper_fixture', 'on', false);
select test.mk_user('sw293_admin', 'admin');
select test.mk_user('sw293_cs', 'va', 'cs');
update staff_profiles set single_limit_cents = 900000 where user_id = test.id('sw293_cs');
create temp table sw293_prog as select id, weekend_premium_bps from program_settings;
update program_settings set weekend_premium_bps = 0 where id = (app.settings()).id;
create temp table sw293_fee as select id, amount_cents, note from fee_defaults where fee_type_code = 'coverage_sold' and vehicle_class is null and effective_to is null;
update fee_defaults set amount_cents = 4000, note = 'test' where fee_type_code = 'coverage_sold' and vehicle_class is null and effective_to is null;

create table test.sw293 (k text primary key, v jsonb);
grant select on test.sw293 to authenticated, service_role;
create function test.sw(p text) returns jsonb language sql stable as $$ select v from test.sw293 where k = p $$;
create function test.swb() returns bookings language sql stable security definer as $$ select * from public.bookings where id = (test.sw('o') ->> 'booking_id')::uuid $$;
create function test.swcar(p text) returns uuid language sql stable as $$ select (test.sw(p) ->> 'vehicle_id')::uuid $$;
create function test.swplan() returns bigint language sql stable security definer as $$
  select coalesce(sum(amount_cents), 0) from public.booking_line_items where booking_id = (test.swb()).id and charge_type = 'coverage_sold' and stage = 'booking' and voided_at is null $$;
-- three cars: $100, $60 and $150 a day
insert into test.sw293 select 'car' || i, app.vehicle_add(test.id('sw293_admin'), jsonb_build_object('supply_type', 'company', 'vin', '2SWPRC00000000' || lpad(i::text, 3, '0'),
  'plate', 'SWP29' || i, 'year', 2024, 'make', 'Kia', 'model', 'Forte', 'rates', jsonb_build_object('daily', d, 'weekend', d, 'weekly', d * 7, 'monthly', d * 30, 'deposit', 30000)))
  from (values (1, 10000), (2, 6000), (3, 15000)) x(i, d);

-- car 2 is in a class whose Protection Plan costs more ($60): a swap that keeps the price must keep the booked $40
create temp table sw293_lux as select id, amount_cents, note from fee_defaults where fee_type_code = 'coverage_sold' and vehicle_class = 'luxury';
insert into fee_defaults (fee_type_code, vehicle_class, amount_cents, note, effective_from)
select 'coverage_sold', 'luxury', 6000, 'test sw293', current_date - 400 where not exists (select 1 from sw293_lux); -- date-safe: a start date long before every test date
update fee_defaults set amount_cents = 6000 where id in (select id from sw293_lux);
update vehicles set class = 'luxury' where id = test.swcar('car2');

-- a confirmed, paid booking on car 1 with the Protection Plan, 3 days
insert into test.sw293 select 'o', app.door(test.id('sw293_cs'), 'aal2', 'ops_do', 'offer_create', jsonb_build_object('vehicle_id', test.swcar('car1'),
  'pickup_at', date_trunc('hour', now()) + interval '5 days', 'return_at', date_trunc('hour', now()) + interval '8 days',
  'renter', jsonb_build_object('full_name', 'Sam Swap', 'email', 'sam.swap@example.test', 'mobile', '(289) 555-0293', 'date_of_birth', '1990-04-05'),
  'coverage_option', 3, 'sales_choice', 'sourced', 'channels', jsonb_build_object('email', true, 'text', false),
  'rental_pay_method', 'e_transfer', 'deposit_pay_method', 'cash'));
do $$
declare v_driver uuid := (select bd.driver_id from booking_drivers bd where bd.booking_id = (test.swb()).id and bd.role = 'renter');
  v_user uuid := (select r.user_id from renters r where r.id = (test.swb()).renter_id); k text;
begin
  foreach k in array array['licence_front', 'licence_back', 'selfie'] loop
    perform app.register_verification_upload((test.swb()).id, v_user, k, v_driver, 'renters/sw293/' || k || '-' || gen_random_uuid() || '.jpg', repeat('e', 64), 'image/jpeg', null, 'identity');
  end loop;
  perform public.renter_save_details(v_user, jsonb_build_object('licence_number', 'N1234-12345-12345', 'licence_issuer', 'ON', 'licence_class', 'G',
    'licence_expiry', (now() + interval '3 years')::date), (test.swb()).id);
  perform public.renter_approve_offer((test.swb()).id, 1, v_user);
end $$;
select app.door(test.id('sw293_cs'), 'aal2', 'ops_do', 'record_booking_payment', jsonb_build_object('booking', (test.swb()).booking_number, 'covers', 'rental', 'method', 'e_transfer', 'reference', 'SW-ET-0293'));
-- confirmed as Confirm offline does (the signing itself is another suite's)
select set_config('app.confirm_offline', (test.swb()).id::text, false);
update bookings set status = 'confirmed' where id = (test.swb()).id and status <> 'confirmed';
select set_config('app.confirm_offline', '', false);
insert into test.sw293 select 'b0', jsonb_build_object('total', (test.swb()).total_due_at_booking_cents, 'rental', (test.swb()).rental_charge_cents, 'plan', test.swplan(),
  'open', app.booking_part_open((test.swb()).id, 'balance'));
select test.eq('confirmed on car 1 with the plan: $300 rental, $40 plan', (test.swb()).status::text || '/' || (test.sw('b0') ->> 'rental') || '/' || (test.sw('b0') ->> 'plan'), 'confirmed/30000/4000');

-- ================================================================ 1. the options and the preview
insert into test.sw293 select 'opts', app.door(test.id('sw293_cs'), 'aal2', 'ops_read', 'car_change_options', jsonb_build_object('booking', (test.swb()).booking_number));
select test.ok('the cheaper car is offered with its rate sheet total', exists (select 1 from jsonb_array_elements(test.sw('opts') -> 'cars') c where (c ->> 'vehicle_id')::uuid = test.swcar('car2') and (c ->> 'difference_cents')::bigint < 0));
-- REQ-1053 (6612): the page asks without the cars (same answer for the booking, no pricing); the form asks with them
select test.eq('without the cars: same refusal and total, no cars priced',
  (select (o ->> 'refusal') is null and (o ->> 'total_cents') = (test.sw('opts') ->> 'total_cents') and o -> 'cars' = '[]'::jsonb
     from app.door(test.id('sw293_cs'), 'aal2', 'ops_read', 'car_change_options', jsonb_build_object('booking', (test.swb()).booking_number, 'cars', false)) o), true);
insert into test.sw293 select 'pk', app.door(test.id('sw293_cs'), 'aal2', 'ops_read', 'car_change_preview', jsonb_build_object('booking', (test.swb()).booking_number, 'vehicle', test.swcar('car2'), 'price', 'keep'));
select test.eq('preview, keep: the total stays', (test.sw('pk') ->> 'total_cents')::bigint, (test.sw('b0') ->> 'total')::bigint);
select test.eq('and no difference', (test.sw('pk') ->> 'difference_cents')::bigint, 0::bigint);
insert into test.sw293 select 'pa', app.door(test.id('sw293_cs'), 'aal2', 'ops_read', 'car_change_preview', jsonb_build_object('booking', (test.swb()).booking_number, 'vehicle', test.swcar('car2'), 'price', 'adjust'));
select test.ok('preview, adjust to the $60 car: a lower total and a refund to approve', (test.sw('pa') ->> 'total_cents')::bigint < (test.sw('b0') ->> 'total')::bigint and (test.sw('pa') ->> 'refund_cents')::bigint > 0);
select test.eq('the preview changed nothing: still car 1, same total, no refund, no history',
  ((test.swb()).vehicle_id = test.swcar('car1'))::text || '/' || ((test.swb()).total_due_at_booking_cents = (test.sw('b0') ->> 'total')::bigint)::text || '/'
  || (select count(*) from refunds where booking_id = (test.swb()).id) || '/' || (select count(*) from booking_events where booking_id = (test.swb()).id and kind = 'car_changed'), 'true/true/0/0');

-- ================================================================ 2. refusals
select test.throws('an unknown price choice', format($$select app.car_change(%L, jsonb_build_object('booking', %L, 'vehicle', %L, 'price', 'cheap', 'reason', 'Test'))$$,
  test.id('sw293_cs'), (test.swb()).booking_number, test.swcar('car2')), 'Keep the same price or adjust it');
select test.throws('keep takes no typed rental', format($$select app.car_change(%L, jsonb_build_object('booking', %L, 'vehicle', %L, 'price', 'keep', 'rental_charge_cents', 100, 'reason', 'Test'))$$,
  test.id('sw293_cs'), (test.swb()).booking_number, test.swcar('car2')), 'takes no rental charge');

-- ================================================================ 3. keep the same price (the default)
insert into test.sw293 select 'k', app.door(test.id('sw293_cs'), 'aal2', 'ops_do', 'car_change', jsonb_build_object('booking', (test.swb()).booking_number, 'vehicle', test.swcar('car2'), 'reason', 'Engine light on car 1'));
select test.eq('on car 2 now', (test.swb()).vehicle_id, test.swcar('car2'));
select test.eq('the default is keep', test.sw('k') ->> 'price', 'keep');
select test.eq('rental, plan and total as booked', (test.swb()).rental_charge_cents || '/' || test.swplan() || '/' || (test.swb()).total_due_at_booking_cents,
  (test.sw('b0') ->> 'rental') || '/' || (test.sw('b0') ->> 'plan') || '/' || (test.sw('b0') ->> 'total'));
select test.eq('no refund, and the open amount is as before the swap (the plan was not paid yet)', (select count(*) from refunds where booking_id = (test.swb()).id) || '/' || coalesce(test.sw('k') ->> 'open_cents', '0'), '0/' || (test.sw('b0') ->> 'open'));
select test.ok('the history says the price was kept', exists (select 1 from booking_events where booking_id = (test.swb()).id and kind = 'car_changed' and note like '%Kept the same price.%' and details ->> 'price' = 'keep'));
select test.ok('the audit log has the choice', exists (select 1 from audit_log where action = 'booking_car_changed' and entity_id = (test.swb()).id::text and after ->> 'price' = 'keep'));
select test.eq('the renter is told: one change applied', (select count(*) from booking_change_requests where booking_id = (test.swb()).id and source = 'staff_car_change' and status = 'applied'), 1::bigint);

-- ================================================================ 4. adjust: the rate sheet, then a typed rental
insert into test.sw293 select 'a3', app.door(test.id('sw293_cs'), 'aal2', 'ops_do', 'car_change', jsonb_build_object('booking', (test.swb()).booking_number, 'vehicle', test.swcar('car3'), 'price', 'adjust', 'reason', 'Renter wants the bigger car'));
select test.eq('adjust to the $150 car: its rate sheet, 3 days', (test.swb()).rental_charge_cents, 45000::bigint);
select test.ok('the total rose and the difference is open for the renter, no refund', (test.sw('a3') ->> 'difference_cents')::bigint > 0 and (select count(*) from refunds where booking_id = (test.swb()).id) = 0);
select test.ok('logged as adjust', exists (select 1 from audit_log where action = 'booking_car_changed' and entity_id = (test.swb()).id::text and after ->> 'price' = 'adjust'));
insert into test.sw293 select 'a2', app.door(test.id('sw293_cs'), 'aal2', 'ops_do', 'car_change', jsonb_build_object('booking', (test.swb()).booking_number, 'vehicle', test.swcar('car2'), 'price', 'adjust', 'rental_charge_cents', 15000, 'reason', 'Goodwill price'));
select test.eq('a typed rental: $150 for the trip, kept as the custom price', (test.swb()).rental_charge_cents || '/' || ((test.swb()).custom_price_at is not null)::text, '15000/true');
select test.ok('the total is now below what was paid', (test.swb()).total_due_at_booking_cents < (test.sw('b0') ->> 'total')::bigint);
select test.eq('the refund only waits for approval, with its To do',
  (select string_agg(status::text, ',') from refunds where booking_id = (test.swb()).id) || '/' || (select count(*) from tasks where booking_id = (test.swb()).id and task_type = 'change_refund' and status = 'open'), 'pending_approval/1');
select test.eq('no money went out', (select count(*) from payments where booking_id = (test.swb()).id and kind = 'refund'), 0::bigint);

-- ================================================================ 5. Edit booking: a new car keeps the price too
insert into test.sw293 select 'b1', jsonb_build_object('total', (test.swb()).total_due_at_booking_cents, 'rental', (test.swb()).rental_charge_cents, 'plan', test.swplan());
select app.door(test.id('sw293_cs'), 'aal2', 'ops_do', 'booking_staff_edit', jsonb_build_object('booking', (test.swb()).booking_number, 'changes', jsonb_build_object('vehicle_id', test.swcar('car1')), 'reason', 'Edit: car 1 again'));
select test.eq('Edit booking: on car 1, rental, plan and total unchanged', ((test.swb()).vehicle_id = test.swcar('car1'))::text || '/' || (test.swb()).rental_charge_cents || '/' || test.swplan() || '/' || (test.swb()).total_due_at_booking_cents,
  'true/' || (test.sw('b1') ->> 'rental') || '/' || (test.sw('b1') ->> 'plan') || '/' || (test.sw('b1') ->> 'total'));

-- ================================================================ 6. REQ-1243 the daily rate of a confirmed booking is edited like a fee; REQ-1244 the cars of a booking as a timeline
-- 7351: Edit the booking takes the daily rate; the rental charge follows (the booked days), and typing both is refused
select test.throws('the daily rate and the whole-trip rental charge together', format($$select app.door(%L, 'aal2', 'ops_do', 'booking_staff_edit', jsonb_build_object('booking', %L, 'changes', jsonb_build_object('daily_rate_cents', 20000, 'rental_charge_cents', 100), 'reason', 'Both'))$$,
  test.id('sw293_cs'), (test.swb()).booking_number), 'not both');
select app.door(test.id('sw293_cs'), 'aal2', 'ops_do', 'booking_staff_edit', jsonb_build_object('booking', (test.swb()).booking_number, 'changes', jsonb_build_object('daily_rate_cents', 20000), 'reason', 'Daily rate agreed'));
select test.eq('a confirmed booking: $200 a day for 3 days is a $600 rental, the daily rate is $200',
  (test.swb()).rental_charge_cents || '/' || (test.swb()).daily_rate_cents || '/' || (test.swb()).billable_days, '60000/20000/3');
select test.ok('the total followed the rental', (test.swb()).total_due_at_booking_cents > (test.sw('b1') ->> 'total')::bigint);
-- three cars on one booking: two swaps after the pickup, one deposit, the days split 1/1/1
insert into booking_vehicle_swaps (booking_id, from_vehicle_id, to_vehicle_id, swapped_at, reason, approved_by) values
  ((test.swb()).id, test.swcar('car1'), test.swcar('car2'), (test.swb()).pickup_at + interval '1 day', 'First swap', test.id('sw293_admin')),
  ((test.swb()).id, test.swcar('car2'), test.swcar('car3'), (test.swb()).pickup_at + interval '2 days', 'Second swap', test.id('sw293_admin'));
update bookings set vehicle_id = test.swcar('car3') where id = (test.swb()).id;
insert into test.sw293 select 'cars', app.door(test.id('sw293_admin'), 'aal2', 'ops_read', 'booking_cars', jsonb_build_object('booking', (test.swb()).booking_number));
select test.eq('the timeline: three cars, 1 day each, the last is the current car', (test.sw('cars') ->> 'cars') || '/' || (select string_agg((s ->> 'days') || (case when (s ->> 'current')::boolean then 'c' else '' end), ',' order by (s ->> 'seq')::int) from jsonb_array_elements(test.sw('cars') -> 'segments') s), '3/1,1,1c');
select test.eq('the rental is shared by days and adds up to the booking', (select sum((s ->> 'rental_cents')::bigint) from jsonb_array_elements(test.sw('cars') -> 'segments') s), (test.swb()).rental_charge_cents);
select test.eq('one deposit for the booking', (test.sw('cars') ->> 'deposit_cents')::bigint, (test.swb()).deposit_cents);
select test.ok('an Admin sees each car''s owner, customer service does not', (select bool_and(s ? 'owner') from jsonb_array_elements(test.sw('cars') -> 'segments') s)
  and not exists (select 1 from jsonb_array_elements(app.door(test.id('sw293_cs'), 'aal2', 'ops_read', 'booking_cars', jsonb_build_object('booking', (test.swb()).booking_number)) -> 'segments') s where s ? 'owner'));
delete from booking_vehicle_swaps where booking_id = (test.swb()).id;
update bookings set vehicle_id = test.swcar('car1') where id = (test.swb()).id;
-- REQ-1233 (7351): the caller pop-up's renter lists the bookings with their numbers
select test.ok('the caller''s bookings list the number', exists (select 1 from jsonb_array_elements(app.caller_renter((test.swb()).renter_id) -> 'bookings') x where x ->> 'number' = (test.swb()).booking_number));

-- REQ-1529 (7951): an offer on another car for a renter whose request is open changes that request: one entry, no second "New request"
insert into test.sw293 select 'rq', to_jsonb(app.request_booking((test.swb()).renter_id, test.swcar('car2'), date_trunc('hour', now()) + interval '30 days', date_trunc('hour', now()) + interval '32 days',
  'standard'::booking_type, null, 'web', null, null, null, 'collected', 'returned', null, null));
create function test.swrq() returns uuid language sql stable as $$ select (test.sw('rq') #>> '{}')::uuid $$;
create function test.swsent(p jsonb) returns jsonb language sql as $$
  select app.door(test.id('sw293_admin'), 'aal2', 'ops_do', 'offer_create', jsonb_build_object('renter_id', (test.swb()).renter_id, 'vehicle_id', test.swcar('car3'),
    'pickup_at', date_trunc('hour', now()) + interval '31 days', 'return_at', date_trunc('hour', now()) + interval '33 days', 'coverage_option', 3, 'message', 'The first car is not free',
    'pickup_location', jsonb_build_object('kind', 'our_location'), 'return_location', jsonb_build_object('kind', 'our_location')) || p) $$;
create function test.swnew() returns integer language sql stable security definer as $$ select count(*)::integer from app_events e where e.payload ->> 'rule' = 'booking_requested'
  and e.payload ->> 'booking_id' in (select id::text from bookings where renter_id = (test.swb()).renter_id) $$;
select test.eq('REQ-1529: the renter''s own request is announced once', test.swnew(), 1);
insert into test.sw293 select 'rq2', test.swsent('{}');
select test.eq('REQ-1529: another car and other dates keep the same request', (test.sw('rq2') ->> 'booking_id') || ' ' || (test.sw('rq2') ->> 'changed_request'), test.swrq() || ' true');
select test.ok('REQ-1529: it has the new car and dates, the plan, and the offer is out', exists (select 1 from bookings b where b.id = test.swrq() and b.status = 'offered' and b.vehicle_id = test.swcar('car3')
  and b.pickup_at = date_trunc('hour', now()) + interval '31 days' and b.coverage_option = 3 and b.rental_charge_cents = 30000 and b.offer_expires_at > now()));
select test.ok('REQ-1529: its history says what it was before', exists (select 1 from booking_events e where e.booking_id = test.swrq() and e.note like 'The request was changed. Before: 2024 Kia Forte%'));
insert into test.sw293 select 'rq3', test.swsent(jsonb_build_object('vehicle_id', test.swcar('car2'), 'rental_charge_cents', 11000, 'price_reason', 'Agreed by phone'));
select test.eq('REQ-1529: an offer already out is changed too, at the agreed price', (select b.vehicle_id = test.swcar('car2') and b.status = 'offered' and b.rental_charge_cents = 11000 and b.id = (test.sw('rq3') ->> 'booking_id')::uuid
  from bookings b where b.id = test.swrq()), true);
-- the price on screen is the price sent: a preview of a change is priced as that change, and changes nothing
insert into test.sw293 select 'rqp', app.staff_offer_preview(test.id('sw293_admin'), jsonb_build_object('renter_id', (test.swb()).renter_id, 'vehicle_id', test.swcar('car2'),
  'pickup_at', date_trunc('hour', now()) + interval '31 days', 'return_at', date_trunc('hour', now()) + interval '33 days', 'coverage_option', 3,
  'pickup_location', jsonb_build_object('kind', 'our_location'), 'return_location', jsonb_build_object('kind', 'our_location')));
select test.eq('REQ-1529: the preview is of the same booking', test.sw('rqp') #>> '{booking,booking_number}', (select booking_number from bookings where id = test.swrq()));
select test.eq('REQ-1529: dates two weeks later are another trip', app.renter_open_request((test.swb()).renter_id, test.swcar('car2'), now() + interval '45 days', now() + interval '47 days'), null);
insert into test.sw293 select 'rq4', test.swsent('{"separate_rental": true}');
select test.eq('REQ-1529: a separate rental is a second booking, and neither is a new request', (test.sw('rq4') ->> 'booking_id' <> test.swrq()::text) || ' ' || test.swnew(), 'true 1');
select test.eq('REQ-1529: the renter is told "we got your request" once', (select count(*)::integer from app_events e where e.code = 'renter_request_received'
  and e.payload ->> 'booking_id' in (select id::text from bookings where renter_id = (test.swb()).renter_id)), 1);
select test.eq('REQ-1529: no task tells an agent to decline the request its own offer just changed', (select string_agg(p.proname, ', ') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'app' and p.prokind = 'f' and p.prosrc ~* 'decline_request the old'), null);
update bookings set status = 'expired' where id in (test.swrq(), (test.sw('rq4') ->> 'booking_id')::uuid);

-- ================================================================ cleanup
update program_settings p set weekend_premium_bps = s.weekend_premium_bps from sw293_prog s where p.id = s.id;
-- the three cars' weekend rate equals daily (allowed only while the premium was 0): raise it, so the rule of
-- 99_weekend_above_daily (no current card with weekend at or below daily) holds for the files after this one
update rate_cards r set weekend_rate_cents = r.daily_rate_cents + 100 from test.sw293 t
 where r.vehicle_id = (t.v ->> 'vehicle_id')::uuid and r.effective_to is null;
update fee_defaults f set amount_cents = s.amount_cents, note = s.note from sw293_fee s where f.id = s.id;
update fee_defaults f set amount_cents = s.amount_cents, note = s.note from sw293_lux s where f.id = s.id;
delete from fee_defaults where note = 'test sw293';
