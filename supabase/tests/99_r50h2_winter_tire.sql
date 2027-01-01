-- R50 hotfix 2 (5142): the winter tire fee per rental, insurer rentals too: the rate a day (and cap) set on the booking with
-- who and why, the booking repriced, the change in its fee changes and history, the renter of a rental they pay told; refused
-- for the wrong person, an Owner Booking, a closed booking and without a reason. Fixtures start with "wt5".
select test.suite('99 r50h2 winter tire');
select test.mk_user('wt5_admin', 'admin');
select test.mk_user('wt5_fin', 'va', 'finance');
select test.mk_user('wt5_fleet', 'va', 'fleet');
select test.mk_owner('wt5_oona');
select test.mk_vehicle('WT5A', 'wt5_oona');
select test.mk_renter('wt5_rhea');
select test.mk_booking('WT5-1', 'WT5A', 'wt5_rhea', '2027-01-10 10:00', '2027-01-14 10:00', 'confirmed');
select test.mk_booking('WT5-2', 'WT5A', 'wt5_rhea', '2027-02-10 10:00', '2027-02-16 10:00', 'confirmed');
select test.mk_booking('WT5-3', 'WT5A', 'wt5_rhea', '2026-10-10 10:00', '2026-10-12 10:00', 'closed');
insert into insurers (name, billing_email) values ('Wt5 Example Mutual', 'claims.wt5@example.test');
update bookings set bill_to = 'insurer', insurer_id = (select id from insurers where name = 'Wt5 Example Mutual') where id = test.id('booking:WT5-2');
select app.sync_booking_price(test.id('booking:WT5-1'));
select app.sync_booking_price(test.id('booking:WT5-2'));

select test.throws('who: Fleet does not change fees', format('select app.booking_winter_tire_set(%L, %L)', test.id('wt5_fleet'), jsonb_build_object('booking', 'WT5-1', 'rate_cents', 1200, 'reason', 'x')), 'Only an Admin, Finance');
select test.throws('why: a change needs its reason', format('select app.booking_winter_tire_set(%L, %L)', test.id('wt5_fin'), jsonb_build_object('booking', 'WT5-1', 'rate_cents', 1200)), 'Say why');
select test.throws('when: a closed booking keeps its fees', format('select app.booking_winter_tire_set(%L, %L)', test.id('wt5_fin'), jsonb_build_object('booking', 'WT5-3', 'rate_cents', 1200, 'reason', 'x')), 'closed');
select test.throws('rate: not a negative rate', format('select app.booking_winter_tire_set(%L, %L)', test.id('wt5_fin'), jsonb_build_object('booking', 'WT5-1', 'rate_cents', -5, 'reason', 'x')), 'rate a day');

-- a renter's rental: tires added at the rental's own rate
insert into test.results (suite, name, passed) select '99 r50h2 winter tire', 'setup', true
  where (select (x ->> 'ok')::boolean from app.booking_winter_tire_set(test.id('wt5_fin'), jsonb_build_object('booking', 'WT5-1', 'rate_cents', 1200, 'reason', 'Agreed on the phone')) x);
select test.eq('renter rental: winter tires at $12 a day for 4 days, on the booking''s add-on, set by Finance',
  (select app.booking_line_key_cents(test.id('booking:WT5-1'), 'addon:winter_tire')::text || '/' ||
          (select ba.unit_price_cents || ':' || ba.added_via || ':' || (ba.added_by = test.id('wt5_fin')) from booking_addons ba join addons a on a.id = ba.addon_id
            where ba.booking_id = test.id('booking:WT5-1') and a.code = 'winter_tire' and ba.status = 'confirmed')),
  '4800/1200:staff:true');
select test.eq('renter rental: the change is in the fee changes and the history, and the total includes it',
  (select count(*) from booking_fee_changes c where c.booking_id = test.id('booking:WT5-1') and c.line_key = 'addon:winter_tire' and c.after_cents = 4800 and c.reason = 'Agreed on the phone')::text || '/' ||
  (select count(*) from booking_events e where e.booking_id = test.id('booking:WT5-1') and e.note like 'Winter tires:%')::text || '/' ||
  ((select total_due_at_booking_cents from bookings where id = test.id('booking:WT5-1')) >= 4800), '1/1/true');
select test.eq('renter rental: the renter is told', (select count(*) from app_events e where e.code = 'renter_winter_tire_changed' and e.entity_id = test.id('booking:WT5-1')), 1::bigint);
select app.booking_winter_tire_set(test.id('wt5_admin'), jsonb_build_object('booking', 'WT5-1', 'rate_cents', 2000, 'cap_cents', 5000, 'reason', 'Cap for this renter'));
select test.eq('renter rental: a new rate and a cap for this rental (4 days at $20, capped at $50)', app.booking_line_key_cents(test.id('booking:WT5-1'), 'addon:winter_tire'), 5000::bigint);
select app.booking_winter_tire_set(test.id('wt5_admin'), jsonb_build_object('booking', 'WT5-1', 'rate_cents', 0, 'reason', 'Renter declined'));
select test.eq('renter rental: 0 removes the tires and their line; the three changes are kept', (select coalesce(app.booking_line_key_cents(test.id('booking:WT5-1'), 'addon:winter_tire'), 0)::text || '/' ||
  (select count(*) from booking_fee_changes c where c.booking_id = test.id('booking:WT5-1') and c.line_key = 'addon:winter_tire')), '0/3');

-- an insurer rental: the same, the insurer's share follows, the renter is not emailed
select app.booking_winter_tire_set(test.id('wt5_fin'), jsonb_build_object('booking', 'WT5-2', 'rate_cents', 1000, 'reason', 'Adjuster approved winter tires'));
select test.eq('insurer rental: winter tires at $10 a day for 6 days, on the insurer''s invoice items',
  app.booking_line_key_cents(test.id('booking:WT5-2'), 'addon:winter_tire')::text || '/' ||
  (select count(*) from jsonb_array_elements(app.insurer_fee_items(test.id('booking:WT5-2'))) i where i ->> 'description' ilike 'Winter tire%')::text, '6000/1');
select test.ok('insurer rental: the insurer''s share includes the tires', (select insurer_share_cents >= 6000 from bookings where id = test.id('booking:WT5-2')));
select test.eq('insurer rental: no email to the renter', (select count(*) from app_events e where e.code = 'renter_winter_tire_changed' and e.entity_id = test.id('booking:WT5-2')), 0::bigint);
select test.eq('door: staff reach it through ops_do winter_tire_set',
  (app.door(test.id('wt5_fin'), 'aal2', 'ops_do', 'winter_tire_set', jsonb_build_object('booking', 'WT5-2', 'rate_cents', 1100, 'reason', 'Adjuster''s rate')) ->> 'after_cents'), '6600');

-- review fix: the cap alone changes only the cap; a call without rate_cents never removes the tires
select app.booking_winter_tire_set(test.id('wt5_fin'), jsonb_build_object('booking', 'WT5-2', 'cap_cents', 4000, 'reason', 'Adjuster cap'));
select test.eq('cap only: the rate stays $11 a day, the line is capped at $40, the tires stay on',
  (select ba.unit_price_cents || '/' || ba.cap_cents || '/' || ba.status from booking_addons ba join addons a on a.id = ba.addon_id where ba.booking_id = test.id('booking:WT5-2') and a.code = 'winter_tire' and ba.status = 'confirmed')
  || '/' || app.booking_line_key_cents(test.id('booking:WT5-2'), 'addon:winter_tire'), '1100/4000/confirmed/4000');
select test.throws('nothing to change: neither rate nor cap', format('select app.booking_winter_tire_set(%L, %L)', test.id('wt5_fin'), jsonb_build_object('booking', 'WT5-2', 'reason', 'x')), 'Send the rate a day, the cap, or both');
select test.throws('cap only on a rental without tires is refused, not added', format('select app.booking_winter_tire_set(%L, %L)', test.id('wt5_fin'), jsonb_build_object('booking', 'WT5-1', 'cap_cents', 3000, 'reason', 'x')), 'has no winter tires');

select app.process_events(100000);
select test.eq('email: the renter''s email is built: no variable missing, to the renter',
  (select count(*) filter (where o.missing_variables = '{}') || '/' || count(*) from notification_outbox o where o.code = 'renter_winter_tire_changed' and coalesce(o.channel, 'email') = 'email'
      and o.entity_id = test.id('booking:WT5-1')) <> '0/0' and not exists (select 1 from notification_outbox o where o.code = 'renter_winter_tire_changed' and o.missing_variables <> '{}'), true);

-- ================================================================ REQ-892 (7151): the tires asked when a car is added
select test.eq('the size is cleaned as printed on the tire', app.tires_check('{"tire_size": "225/45 r17", "tire_season": "winter"}') ->> 'tire_size', '225/45R17');
select test.throws('a size that is not one is refused', $$select app.tires_check('{"tire_size": "big ones"}')$$, 'as printed on the tire');
select test.throws('a season that is not one is refused', $$select app.tires_check('{"tire_season": "spring"}')$$, 'Choose summer, winter');
create temp table wt5_car as select (app.add_owner_vehicle(test.id('owner:wt5_oona'),
  '{"vin": "2WTRE7151RA000892", "title_status": "owned_outright", "year": 2021, "make": "Honda", "model": "Civic", "colour": "Grey", "odometer_km": 41000, "tire_size": "205/55R16", "tire_season": "all_season"}'::jsonb, null, null) ->> 'vehicle_id')::uuid id;
select test.eq('an owner adding a car gives its tires: stored on the car', (select v.tire_size || ':' || v.tire_season from vehicles v join wt5_car c on c.id = v.id), '205/55R16:all_season');
select test.ok('the VIN list checks and stores them too', position('app.tires_check(x)' in pg_get_functiondef('app.owner_add_vins(uuid, jsonb)'::regprocedure)) > 0);

-- REQ-1531 (7954): winter tires are offered only on a car with a winter set on record, never on one we know nothing about
update addons set available_months = '{}' where code = 'winter_tire';
create function pg_temp.wt5_sold() returns boolean language sql as $$ select exists (select 1 from jsonb_array_elements(app.addons_for_car((select id from vehicles where id = test.id('vehicle:WT5A')),
  timestamptz '2027-01-20 15:00+00', timestamptz '2027-01-22 15:00+00', null)) a where a ->> 'code' = 'winter_tire') $$;
select test.ok('REQ-1531: no tire record: not offered', not pg_temp.wt5_sold());
insert into vehicle_tire_sets (vehicle_id, season, on_car) values (test.id('vehicle:WT5A'), 'all_season', true);
select test.ok('REQ-1531: all-seasons only: not offered', not pg_temp.wt5_sold());
insert into vehicle_tire_sets (vehicle_id, season, on_car) values (test.id('vehicle:WT5A'), 'winter', false);
select test.ok('REQ-1531: a winter set stored: offered', pg_temp.wt5_sold());
