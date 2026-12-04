-- 99: REQ-551 (migration 5600). The odometer and the next oil change given when a car is added go on the car and its Oil and
-- filter item; the stated km is the next due until a service is recorded after it; Admin or Fleet can set it later; the VIN
-- list applies both to the cars it makes. Fixtures start with "rq551_".
select test.suite('99 REQ-551 next oil change and odometer when a car is added');

select test.mk_user('rq551_admin', 'admin');
select test.mk_user('rq551_fleet', 'va', 'fleet');
select test.mk_user('rq551_cs', 'va', 'cs');
select test.mk_owner('rq551_olga');
create table test.r551 (k text primary key, v jsonb);
create function test.r551v(p text) returns uuid language sql stable as $$ select (v ->> 'vehicle_id')::uuid from test.r551 where k = p $$;
create function test.r551oil(p uuid) returns text language sql stable as $$
  select concat_ws('|', stated_next_due_km, next_due_km, status) from vehicle_service_items where vehicle_id = p and item_code = 'oil_filter' $$;

-- ================================================================ 1. added with both
insert into test.r551 select 'a', app.add_owner_vehicle(test.id('owner:rq551_olga'), jsonb_build_object('vin', '5RX5510000000A551', 'title_status', 'owned_outright',
  'year', 2021, 'make', 'Honda', 'model', 'Accord', 'odometer_km', '64,200', 'next_oil_change_km', '68000'), test.id('rq551_olga'));
select test.eq('the odometer goes on the car (commas allowed)', (select odometer_km from vehicles where id = test.r551v('a')), 64200);
select test.eq('and is the car''s current km for the tracker', app.maint_current_km(test.r551v('a')), 64200);
select test.eq('the next oil change is the Oil and filter item''s next due: 3,800 km away is ok', test.r551oil(test.r551v('a')), '68000|68000|ok');
select test.ok('its detail says it was given when the car was added',
  (select detail like 'Next at 68,000 km%given when the car was added%' from vehicle_service_items where vehicle_id = test.r551v('a') and item_code = 'oil_filter'));
select app.maint_add_reading(test.r551v('a'), 67950, now(), 'manual');
select test.eq('within the due-soon distance it is due soon', test.r551oil(test.r551v('a')), '68000|68000|due_soon');
select app.maint_add_reading(test.r551v('a'), 68500, now(), 'manual');
select test.eq('past it, overdue', test.r551oil(test.r551v('a')), '68000|68000|overdue');
select test.ok('the car''s worst status says so', app.maint_refresh(test.r551v('a')) = 'overdue');

-- a service recorded after the stated day takes over
select app.door(test.id('rq551_admin'), 'aal2', 'ops_do', 'maint_record', jsonb_build_object('vehicle_id', test.r551v('a'), 'done_on', app.today(), 'odometer_km', 68500,
  'items', jsonb_build_array('oil_filter'), 'payer', 'none'));
select test.eq('an oil change recorded today: the next due is from the service (the 0089 interval), not the stated km',
  (select (next_due_km > 68500)::text || '|' || status from vehicle_service_items where vehicle_id = test.r551v('a') and item_code = 'oil_filter'), 'true|ok');

-- ================================================================ 2. without them: nothing stated, as before
insert into test.r551 select 'b', app.add_owner_vehicle(test.id('owner:rq551_olga'), jsonb_build_object('vin', '5RX5510000000B551', 'title_status', 'owned_outright',
  'year', 2020, 'make', 'Honda', 'model', 'Civic'), test.id('rq551_olga'));
select test.ok('a car added without them has no stated due (the forms and actions require them)',
  not exists (select 1 from vehicle_service_items where vehicle_id = test.r551v('b') and stated_next_due_km is not null));

-- ================================================================ 3. set later: Admin or Fleet only
select test.throws('an owner cannot set it', format($$select app.maint_set_stated_due(%L, %L, 'oil_filter', 90000)$$, test.id('rq551_olga'), test.r551v('b')), 'Not permitted%');
select test.throws('customer service cannot set it', format($$select app.maint_set_stated_due(%L, %L, 'oil_filter', 90000)$$, test.id('rq551_cs'), test.r551v('b')), 'Not permitted%');
select test.throws('a km of 0 is refused', format($$select app.maint_set_stated_due(%L, %L, 'oil_filter', 0)$$, test.id('rq551_fleet'), test.r551v('b')), 'Enter the km%');
select test.eq('Fleet sets it', app.maint_set_stated_due(test.id('rq551_fleet'), test.r551v('b'), 'oil_filter', 90000) ->> 'next_due_km', '90000');
select test.eq('with no odometer yet it is the next due, status unknown until a reading', test.r551oil(test.r551v('b')), '90000|90000|unknown');
select app.maint_add_reading(test.r551v('b'), 52000, now(), 'manual');
select test.eq('with a reading it is ok', test.r551oil(test.r551v('b')), '90000|90000|ok');
select test.eq('the setter is recorded', (select stated_by from vehicle_service_items where vehicle_id = test.r551v('b') and item_code = 'oil_filter'), test.id('rq551_fleet'));

-- ================================================================ 4. execute is not public
select test.ok('the new functions are not callable by browser roles',
  not has_function_privilege('authenticated', 'app.maint_set_stated_due(uuid, uuid, text, integer)', 'execute')
  and not has_function_privilege('anon', 'app.maint_state_due(uuid, uuid, text, integer)', 'execute'));
