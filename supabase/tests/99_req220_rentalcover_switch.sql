-- 99: REQ-220 (migration 5820): the Protection Plan (RentalCover) on or off per partner and per car. 01 Motors cars start
-- off, except a car marked insurance included; every other car is on; a car's own switch wins.
-- Fixtures start with "rq220"; test data only.
select test.suite('99 req220 rentalcover switch per partner and car');

select test.mk_user('rq220_admin', 'admin');
select test.mk_user('rq220_fleet', 'va', 'fleet');
select test.mk_user('rq220_sales', 'va', 'sales');
select test.mk_owner('rq220_owner');
select test.mk_vehicle('rq220_own', 'rq220_owner');
-- a 01 Motors car (0093's data) and our own car, both worth less than the cap
create temp table rq220_car as
  select v.id from vehicles v join partners p on p.id = v.partner_id where lower(p.business_name) = '01 motors' order by v.partner_sheet_name limit 1;
update vehicles set replacement_value_cents = 2000000, insurance_included = false, rentalcover_mode = null where id in ((select id from rq220_car), test.id('vehicle:rq220_own'));

select test.eq('01 Motors starts with the Protection Plan off', (select rentalcover_enabled from partners where lower(business_name) = '01 motors'), false);
select test.eq('every other partner starts on', (select bool_and(rentalcover_enabled) from partners where lower(business_name) <> '01 motors'), true);
select test.eq('a 01 Motors car is not offered the plan, whatever its value',
  (select (app.rentalcover_check(id) ->> 'allowed') || ':' || (app.rentalcover_check(id) ->> 'reason') from rq220_car),
  'false:The Protection Plan is not offered for this car: choose your own policy with OPCF 27, or credit card coverage.');
select test.eq('our own car under the cap is offered it', app.rentalcover_allowed(test.id('vehicle:rq220_own')), true);
update vehicles set insurance_included = true where id = (select id from rq220_car);
select test.eq('a 01 Motors car marked insurance included (no insurance needed) is offered it', (select app.rentalcover_allowed(id) from rq220_car), true);
update vehicles set insurance_included = false where id = (select id from rq220_car);

-- the car's own switch, through the door (Admin or Fleet)
select app.door(test.id('rq220_fleet'), 'aal1', 'ops_do', 'rentalcover_switch_save', jsonb_build_object('vehicle_id', (select id from rq220_car), 'rentalcover_mode', 'on'));
select test.eq('Fleet turns it on for one 01 Motors car', (select app.rentalcover_allowed(id) from rq220_car), true);
select test.eq('the value cap still applies after the switch', (select (app.rentalcover_check(id) ->> 'cap_cents')::bigint > 0 from rq220_car), true);
update vehicles set replacement_value_cents = 9000000 where id = (select id from rq220_car);
select test.eq('switched on but worth more than the cap: not offered', (select app.rentalcover_allowed(id) from rq220_car), false);
update vehicles set replacement_value_cents = 2000000 where id = (select id from rq220_car);
select app.door(test.id('rq220_admin'), 'aal2', 'admin_do', 'rentalcover_switch_save', jsonb_build_object('vehicle_id', test.id('vehicle:rq220_own'), 'rentalcover_mode', 'off'));
select test.eq('the Admin turns it off for our own car', app.rentalcover_allowed(test.id('vehicle:rq220_own')), false);
select test.eq('the change is in the audit log',
  (select after ->> 'rentalcover_mode' from audit_log where action = 'rentalcover_switch_save' and entity_id = test.id('vehicle:rq220_own')::text order by id desc limit 1), 'off');
select app.door(test.id('rq220_admin'), 'aal2', 'admin_do', 'rentalcover_switch_save', jsonb_build_object('vehicle_id', test.id('vehicle:rq220_own'), 'rentalcover_mode', ''));
select test.eq('empty follows the partner rule again (on for a car that is not a partner''s)', app.rentalcover_allowed(test.id('vehicle:rq220_own')), true);

-- the partner's switch, for the cars without their own
select app.door(test.id('rq220_admin'), 'aal2', 'admin_do', 'rentalcover_switch_save', jsonb_build_object('vehicle_id', (select id from rq220_car), 'rentalcover_mode', ''));
select app.door(test.id('rq220_admin'), 'aal2', 'admin_do', 'rentalcover_switch_save',
  jsonb_build_object('partner_id', (select id from partners where lower(business_name) = '01 motors'), 'rentalcover_enabled', true));
select test.eq('the partner switched on: its cars are offered it', (select app.rentalcover_allowed(id) from rq220_car), true);
select test.eq('the partner page shows the switch',
  (app.partner_detail(test.id('rq220_admin'), (select id from partners where lower(business_name) = '01 motors')) ->> 'rentalcover_enabled')::boolean, true);
select test.eq('the partner''s car row shows the car''s switch and the result',
  (select (r ->> 'rentalcover_allowed') || ':' || coalesce(r ->> 'rentalcover_mode', 'partner') from rq220_car c, app.partner_car_row(c.id) r), 'true:partner');
select app.door(test.id('rq220_admin'), 'aal2', 'admin_do', 'rentalcover_switch_save',
  jsonb_build_object('partner_id', (select id from partners where lower(business_name) = '01 motors'), 'rentalcover_enabled', false));
select test.eq('and off again', (select app.rentalcover_allowed(id) from rq220_car), false);

-- who may
select test.throws('Sales may not switch it', format($$select app.door(%L, 'aal1', 'ops_do', 'rentalcover_switch_save', '{"vehicle_id": "%s", "rentalcover_mode": "on"}'::jsonb)$$,
  test.id('rq220_sales'), test.id('vehicle:rq220_own')), '%Only an Admin or Fleet%');
select test.throws('only on, off or empty', format($$select app.rentalcover_switch_save(%L, '{"vehicle_id": "%s", "rentalcover_mode": "maybe"}'::jsonb)$$,
  test.id('rq220_admin'), test.id('vehicle:rq220_own')), '%on, off%');
select test.eq('grants: the browser roles run none of the new functions',
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'app' and p.proname in ('rentalcover_switch_save', 'rentalcover_check_pre5820', 'partner_detail_pre5820', 'partner_car_row_pre5820')
      and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))), 0::bigint);
