-- 99: an Admin and field work (migrations 5241 and 5247; REQ-150, REQ-158). REQ-158 (Nov 28: "You should remove the field
-- staff, whatever, from my admin account, obviously"): a field job or a shift never makes an Admin field staff; an Admin
-- can never hold the field function (0882), so field work is "view as" only. A field person's shifts work as before.
-- Fixtures "afs"; example.test only.
select test.suite('99 admin field shifts');
-- REQ-483 (5672): this file tests the older shift machinery, which the manual-shifts switch turns off
update program_settings set field_shifts_manual = false;
grant usage on schema test to service_role;

select test.mk_user('afs_admin', 'admin');
select test.mk_user('afs_admin2', 'admin');
select test.mk_user('afs_cs', 'va', 'cs');
select test.mk_user('afs_field', 'field');
select test.mk_owner('afs_o');
select test.mk_vehicle('AFS01', 'afs_o', 'managed', 45000, 2500, 3500, date '2026-08-01');
create function test.afs_at(p_days integer, p_hour integer) returns timestamptz language sql as $$
  select ((app.today() + p_days)::timestamp + make_interval(hours => p_hour)) at time zone 'America/Toronto' $$;
insert into field_shift_slots (id, starts_at, ends_at, capacity, created_by)
values (test.id('afs_slot1'), test.afs_at(2, 9), test.afs_at(2, 17), 3, test.id('afs_admin')),
       (test.id('afs_slot2'), test.afs_at(3, 9), test.afs_at(3, 17), 3, test.id('afs_admin'));

-- ================================================================ 1. an Admin without field work
select test.eq('an Admin without field work is not field staff', (app.my_roles(test.id('afs_admin')) ->> 'field')::boolean, false);
select test.throws('an Admin without field work has no shifts to read', $$select public.door(test.id('afs_admin'), null, 'field_read', 'my_shifts', '{}')$$, 'Not permitted');
select test.throws('an Admin without field work cannot take a shift', format($$select public.door(test.id('afs_admin'), null, 'field_do', 'shift_take', jsonb_build_object('slot', %L))$$, test.id('afs_slot1')));

-- ================================================================ 2. a field job or a shift does not make an Admin field staff (the owner's case)
insert into field_jobs (vehicle_id, kind, scheduled_at, assigned_to, dispatched_by)
values (test.id('vehicle:AFS01'), 'detail', now() + interval '1 day', test.id('afs_admin'), test.id('afs_admin'));
insert into field_shift_plans (slot_id, staff_id, starts_at, ends_at)
select id, test.id('afs_admin'), starts_at, ends_at from field_shift_slots where id = test.id('afs_slot2');
select test.eq('an Admin with a field job and a shift is not field staff', (app.my_roles(test.id('afs_admin')) ->> 'field')::boolean, false);
select test.eq('so he gets no field pages of his own', app.user_is_field(test.id('afs_admin')), false);
select test.throws('and has no shifts to read', $$select public.door(test.id('afs_admin'), null, 'field_read', 'my_shifts', '{}')$$, 'Not permitted');

-- ================================================================ 3. nobody else changes
select test.throws('another Admin has no shifts either', $$select public.door(test.id('afs_admin2'), null, 'field_read', 'my_shifts', '{}')$$, 'Not permitted');
select test.throws('customer service still has no shifts', $$select public.door(test.id('afs_cs'), null, 'field_read', 'my_shifts', '{}')$$);
select test.eq('a field person reads his shifts as before', jsonb_typeof(public.door(test.id('afs_field'), null, 'field_read', 'my_shifts', '{}') -> 'mine'), 'array');

