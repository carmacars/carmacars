-- 99: REQ-714 (5522): the staff Check-ins and check-outs tab lists the pickups and returns due in the next days, late ones
-- first. ops_read handovers_due; staff who hand cars over only. Uses only helpers.sql. Fixtures start with "hd".
select test.suite('99 REQ-714 check-ins and check-outs due (5522)');

select test.mk_user('hd_fleet', 'va', 'fleet');
select test.mk_user('hd_fin', 'va', 'finance');
select test.mk_user('hd_owner_u', 'owner');
select test.mk_owner('hd_o');
select test.mk_vehicle('HDV1', 'hd_o');
select test.mk_vehicle('HDV2', 'hd_o');
select test.mk_vehicle('HDV3', 'hd_o');
select test.mk_vehicle('HDV4', 'hd_o');
select test.mk_vehicle('HDV5', 'hd_o');
select test.mk_vehicle('HDV6', 'hd_o');
select test.mk_vehicle('HDV7', 'hd_o');
select test.mk_vehicle('HDV8', 'hd_o');
select test.mk_renter('hd_r');
create function test.hd_at(p_days numeric) returns text language sql as $$
  select to_char((now() + make_interval(secs => p_days * 86400)) at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI') $$;
-- pickups: due in 1 day (listed), late by 2 days (listed), due in 6 days (not), late by 9 days (not)
select test.mk_booking('HD-1', 'HDV1', 'hd_r', test.hd_at(1), test.hd_at(3), 'confirmed');
select test.mk_booking('HD-2', 'HDV2', 'hd_r', test.hd_at(-2), test.hd_at(1), 'confirmed');
select test.mk_booking('HD-3', 'HDV3', 'hd_r', test.hd_at(6), test.hd_at(8), 'confirmed');
select test.mk_booking('HD-4', 'HDV4', 'hd_r', test.hd_at(-9), test.hd_at(-6), 'confirmed');
-- returns: overdue by a day (listed), due in 2 days (listed), due in 6 days (not)
select test.mk_booking('HD-5', 'HDV5', 'hd_r', test.hd_at(-4), test.hd_at(-1), 'on_rent');
select test.mk_booking('HD-6', 'HDV6', 'hd_r', test.hd_at(-4), test.hd_at(2), 'on_rent');
select test.mk_booking('HD-7', 'HDV7', 'hd_r', test.hd_at(-4), test.hd_at(6), 'on_rent');
-- never listed: a closed booking
select test.mk_booking('HD-8', 'HDV8', 'hd_r', test.hd_at(-6), test.hd_at(-5), 'closed');

create temp table hd_3 as select public.door(test.id('hd_fleet'), null, 'ops_read', 'handovers_due', '{}'::jsonb) r;
select test.eq('3 days: the due pickups and returns, in time order, with the kind',
  (select string_agg((x ->> 'booking_number') || ':' || (x ->> 'kind'), ',' order by x ->> 'at') from hd_3, jsonb_array_elements(r) x where x ->> 'booking_number' like 'HD-%'),
  'HD-2:pickup,HD-5:return,HD-1:pickup,HD-6:return');
select test.eq('late flags: the late pickup and the overdue return only',
  (select string_agg(x ->> 'booking_number', ',' order by x ->> 'booking_number') from hd_3, jsonb_array_elements(r) x where (x ->> 'late')::boolean and x ->> 'booking_number' like 'HD-%'), 'HD-2,HD-5');
select test.eq('a row carries the car, the plate and the renter',
  (select (x ->> 'vehicle') is not null and (x ->> 'plate') is not null and (x ->> 'renter') is not null from hd_3, jsonb_array_elements(r) x where x ->> 'booking_number' = 'HD-1'), true);
select test.eq('a week ahead: the later pickup and return join',
  (select count(*) from jsonb_array_elements(public.door(test.id('hd_fleet'), null, 'ops_read', 'handovers_due', '{"days": 7}'::jsonb)) x where x ->> 'booking_number' like 'HD-%'), 6::bigint);
select test.eq('today only: the late ones, nothing for the next days',
  (select string_agg(x ->> 'booking_number', ',' order by x ->> 'booking_number') from jsonb_array_elements(public.door(test.id('hd_fleet'), null, 'ops_read', 'handovers_due', '{"days": 0}'::jsonb)) x where x ->> 'booking_number' like 'HD-%'),
  'HD-2,HD-5');
select test.throws('who: finance does not hand cars over',
  format($$select public.door(%L, null, 'ops_read', 'handovers_due', '{}'::jsonb)$$, test.id('hd_fin')), 'Not permitted');
select test.throws('who: an owner is refused',
  format($$select public.door(%L, null, 'ops_read', 'handovers_due', '{}'::jsonb)$$, test.id('hd_owner_u')), 'Not permitted');
select test.eq('privileges: the read is not callable from a browser', (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'app' and p.proname in ('handovers_due', 'door_pre5522') and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))), 0::bigint);
-- the id of a booking from its number (the check-out photo upload needs the id)
select test.eq('booking id: from the number, for staff who hand cars over',
  (public.door(test.id('hd_fleet'), null, 'ops_read', 'handover_booking_id', '{"booking": "hd-1"}'::jsonb) ->> 'id')::uuid, (select id from bookings where booking_number = 'HD-1'));
select test.throws('booking id: finance is refused',
  format($$select public.door(%L, null, 'ops_read', 'handover_booking_id', '{"booking": "HD-1"}'::jsonb)$$, test.id('hd_fin')), 'Not permitted');
