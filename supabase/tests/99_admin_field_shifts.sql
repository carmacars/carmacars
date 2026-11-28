-- 99: an Admin opens his own field shifts (migration 5241, REQ-150, Nov 28: "when I click on my shift it says the server is
-- busy"). An Admin with field work of his own (a field job or a shift) is field staff for his own shifts; an Admin without
-- any is not; the run-as setting never outlives the call. Fixtures "afs"; example.test only.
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

-- ================================================================ 2. an Admin with a field job of his own (the owner's case)
insert into field_jobs (vehicle_id, kind, scheduled_at, assigned_to, dispatched_by)
values (test.id('vehicle:AFS01'), 'detail', now() + interval '1 day', test.id('afs_admin'), test.id('afs_admin'));
select test.eq('an Admin with a field job is field staff for the portal', (app.my_roles(test.id('afs_admin')) ->> 'field')::boolean, true);
select test.eq('the Admin reads his shifts (the page opens)', jsonb_typeof(public.door(test.id('afs_admin'), null, 'field_read', 'my_shifts', '{}') -> 'mine'), 'array');
select test.eq('the Admin sees the open shifts', (select count(*) from jsonb_array_elements(public.door(test.id('afs_admin'), null, 'field_read', 'my_shifts', '{}') -> 'open') o
  where (o ->> 'id')::uuid in (test.id('afs_slot1'), test.id('afs_slot2'))), 2::bigint);
select test.eq('the Admin takes a shift for himself', (public.door(test.id('afs_admin'), null, 'field_do', 'shift_take', jsonb_build_object('slot', test.id('afs_slot1'))) ->> 'id') is not null, true);
select test.eq('the shift is his', (select count(*) from field_shift_plans where staff_id = test.id('afs_admin') and slot_id = test.id('afs_slot1') and cancelled_at is null), 1::bigint);
select test.eq('his shift shows on his page', (select count(*) from jsonb_array_elements(public.door(test.id('afs_admin'), null, 'field_read', 'my_shifts', '{}') -> 'mine') m
  where m ->> 'id' = (select id::text from field_shift_plans where staff_id = test.id('afs_admin') and slot_id = test.id('afs_slot1'))), 1::bigint);
select test.eq('the run-as setting is cleared after the call', coalesce(current_setting('app.admin_field_as', true), ''), '');
select test.eq('outside his shift calls the Admin is not a field person', app.is_field_person(test.id('afs_admin')), false);

-- ================================================================ 3. an Admin with only a shift (the job done long ago)
update field_jobs set status = 'cancelled' where assigned_to = test.id('afs_admin');
select test.eq('an Admin holding a shift is still field staff', (app.my_roles(test.id('afs_admin')) ->> 'field')::boolean, true);
select test.eq('and still reads his shifts', jsonb_array_length(public.door(test.id('afs_admin'), null, 'field_read', 'my_shifts', '{}') -> 'mine') >= 1, true);
select test.eq('he gives his shift up', public.door(test.id('afs_admin'), null, 'field_do', 'shift_drop',
  jsonb_build_object('reason', 'Owner testing', 'id', (select id from field_shift_plans where staff_id = test.id('afs_admin') and slot_id = test.id('afs_slot1')))) is not null, true);
select test.eq('the shift is given up', (select count(*) from field_shift_plans where staff_id = test.id('afs_admin') and cancelled_at is null), 0::bigint);
select test.eq('with no field work left he is not field staff', (app.my_roles(test.id('afs_admin')) ->> 'field')::boolean, false);

-- ================================================================ 4. nobody else changes
select test.throws('another Admin cannot read shifts through him', $$select public.door(test.id('afs_admin2'), null, 'field_read', 'my_shifts', '{}')$$, 'Not permitted');
select test.throws('customer service still has no shifts', $$select public.door(test.id('afs_cs'), null, 'field_read', 'my_shifts', '{}')$$);
select test.eq('a field person reads his shifts as before', jsonb_typeof(public.door(test.id('afs_field'), null, 'field_read', 'my_shifts', '{}') -> 'mine'), 'array');

