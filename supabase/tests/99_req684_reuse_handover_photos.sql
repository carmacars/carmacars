-- 99: REQ-684 (5520): one button reuses the other side's photos on a check-in or check-out. ops_read handover_reuse_source
-- names the source: a check-out reuses this booking's check-in; a check-in reuses the car's last check-out of an earlier
-- booking. Never the licence or a selfie; staff who hand cars over only. Uses only helpers.sql. Fixtures start with "rp".
select test.suite('99 REQ-684 reuse the check-in or check-out photos (5520)');

select test.mk_user('rp_sales', 'va', 'sales');
select test.mk_user('rp_owner_u', 'owner');
select test.mk_owner('rp_o');
select test.mk_vehicle('RPV', 'rp_o');
select test.mk_renter('rp_r');
select test.mk_booking('RP-1', 'RPV', 'rp_r', '2031-04-01 10:00', '2031-04-03 10:00', 'closed');
select test.mk_booking('RP-2', 'RPV', 'rp_r', '2031-04-05 10:00', '2031-04-07 10:00', 'confirmed');

set session_replication_role = replica;
insert into condition_reports (id, vehicle_id, booking_id, kind, performed_by_role, performed_at, completed_at, odometer_km, fuel_pct)
values ('00000000-0000-4000-8000-0000000068a1', test.id('vehicle:RPV'), test.id('booking:RP-1'), 'pickup', 'staff', '2031-04-01 10:00', '2031-04-01 10:10', 45100, 100),
       ('00000000-0000-4000-8000-0000000068a2', test.id('vehicle:RPV'), test.id('booking:RP-1'), 'return', 'staff', '2031-04-03 10:00', '2031-04-03 10:10', 45210, 74);
insert into condition_report_photos (condition_report_id, seq, shot, angle, storage_path) values
  ('00000000-0000-4000-8000-0000000068a1', 1, 'front', 'front', 'bookings/x/one-screen/p1.jpg'),
  ('00000000-0000-4000-8000-0000000068a2', 1, 'front', 'front', 'bookings/x/one-screen/r1.jpg'),
  ('00000000-0000-4000-8000-0000000068a2', 2, 'instrument_cluster', 'dashboard', 'bookings/x/one-screen/r2.jpg'),
  ('00000000-0000-4000-8000-0000000068a2', 3, 'other', 'selfie', 'bookings/x/one-screen/r3.jpg'),
  ('00000000-0000-4000-8000-0000000068a2', 4, 'licence', null, 'bookings/x/one-screen/r4.jpg');
set session_replication_role = origin;

create temp table rp_in as select public.door(test.id('rp_sales'), null, 'ops_read', 'handover_reuse_source',
  jsonb_build_object('booking', test.id('booking:RP-2'), 'kind', 'pickup')) r;
select test.eq('check-in: the car''s last check-out of the earlier booking, its odometer and fuel',
  (select (r ->> 'found') || '/' || (r ->> 'kind') || '/' || (r ->> 'booking_number') || '/' || (r ->> 'odometer_km') || '/' || (r ->> 'fuel_pct') from rp_in),
  'true/return/RP-1/45210/74');
select test.eq('check-in: the photos without the selfie and the licence',
  (select string_agg(x ->> 'path', ',' order by x ->> 'path') from rp_in, jsonb_array_elements(r -> 'photos') x),
  'bookings/x/one-screen/r1.jpg,bookings/x/one-screen/r2.jpg');

select test.eq('check-out: this booking''s own check-in',
  (select (r ->> 'kind') || '/' || (r ->> 'odometer_km') || '/' || jsonb_array_length(r -> 'photos')
     from (select public.door(test.id('rp_sales'), null, 'ops_read', 'handover_reuse_source', jsonb_build_object('booking', test.id('booking:RP-1'), 'kind', 'return')) r) q),
  'pickup/45100/1');
select test.eq('check-out: nothing to reuse when the booking has no finished check-in',
  (select r ->> 'found' from (select public.door(test.id('rp_sales'), null, 'ops_read', 'handover_reuse_source', jsonb_build_object('booking', test.id('booking:RP-2'), 'kind', 'return')) r) q),
  'false');
select test.throws('who: someone who does not hand cars over is refused',
  format($$select public.door(%L, null, 'ops_read', 'handover_reuse_source', jsonb_build_object('booking', %L, 'kind', 'pickup'))$$, test.id('rp_owner_u'), test.id('booking:RP-2')), 'Not permitted');
select test.throws('kind: only pickup or return',
  format($$select public.door(%L, null, 'ops_read', 'handover_reuse_source', jsonb_build_object('booking', %L, 'kind', 'swap_in'))$$, test.id('rp_sales'), test.id('booking:RP-2')), 'Say check-in');

select test.eq('privileges: the reuse read is not callable from a browser', (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and p.proname in ('handover_reuse_source', 'door_pre5520') and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))), 0::bigint);
