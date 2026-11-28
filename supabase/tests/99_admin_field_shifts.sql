-- 99: an Admin and field work (migrations 5241 and 5247; REQ-150, REQ-158). REQ-158 (Nov 28: "You should remove the field
-- staff, whatever, from my admin account, obviously"): a field job or a shift no longer makes an Admin field staff. Only
-- an Admin who holds the field function himself (an active staff profile with field) is field staff, and he opens his own
-- shifts (REQ-150); the run-as setting never outlives the call. Fixtures "afs"; example.test only.
select test.suite('99 admin field shifts');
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

-- ================================================================ 3. an Admin who holds the field function himself
insert into staff_profiles (user_id, staff_type, field_function) values (test.id('afs_admin2'), 'field', 'driver_detailer');
update staff_profiles set onboarding_exempt = true where user_id = test.id('afs_admin2');
select test.eq('the field function is held', (select 'field' = any (functions) from staff_profiles where user_id = test.id('afs_admin2')), true);
select test.eq('an Admin with the field function is field staff', (app.my_roles(test.id('afs_admin2')) ->> 'field')::boolean, true);
select test.eq('he reads his shifts (the page opens)', jsonb_typeof(public.door(test.id('afs_admin2'), null, 'field_read', 'my_shifts', '{}') -> 'mine'), 'array');
select test.eq('he takes a shift for himself', (public.door(test.id('afs_admin2'), null, 'field_do', 'shift_take', jsonb_build_object('slot', test.id('afs_slot1'))) ->> 'id') is not null, true);
select test.eq('the shift is his', (select count(*) from field_shift_plans where staff_id = test.id('afs_admin2') and slot_id = test.id('afs_slot1') and cancelled_at is null), 1::bigint);
select test.eq('his shift shows on his page', (select count(*) from jsonb_array_elements(public.door(test.id('afs_admin2'), null, 'field_read', 'my_shifts', '{}') -> 'mine') m
  where m ->> 'id' = (select id::text from field_shift_plans where staff_id = test.id('afs_admin2') and slot_id = test.id('afs_slot1'))), 1::bigint);
select test.eq('the run-as setting is cleared after the call', coalesce(current_setting('app.admin_field_as', true), ''), '');
select test.eq('outside his shift calls the Admin is not a field person', app.is_field_person(test.id('afs_admin2')), false);
select test.eq('he gives his shift up', public.door(test.id('afs_admin2'), null, 'field_do', 'shift_drop',
  jsonb_build_object('reason', 'Owner testing', 'id', (select id from field_shift_plans where staff_id = test.id('afs_admin2') and slot_id = test.id('afs_slot1')))) is not null, true);
update staff_profiles set is_active = false where user_id = test.id('afs_admin2');
select test.eq('with the field function ended he is not field staff', (app.my_roles(test.id('afs_admin2')) ->> 'field')::boolean, false);

-- ================================================================ 4. nobody else changes
select test.throws('the first Admin still cannot read shifts', $$select public.door(test.id('afs_admin'), null, 'field_read', 'my_shifts', '{}')$$, 'Not permitted');
select test.throws('customer service still has no shifts', $$select public.door(test.id('afs_cs'), null, 'field_read', 'my_shifts', '{}')$$);
select test.eq('a field person reads his shifts as before', jsonb_typeof(public.door(test.id('afs_field'), null, 'field_read', 'my_shifts', '{}') -> 'mine'), 'array');

