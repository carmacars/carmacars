-- 99: migration 5671 (REQ-525): a resignation frees every shift after the request day (the slot stays, with nobody on it),
-- an access ended early frees every shift still to come, the Admins get one To do listing them, nobody is put on a new shift.
-- Fixtures "s525".
select test.suite('99 req525 shifts after the request day (5671)');
select test.mk_user('s525_admin', 'admin');
select test.mk_user('s525_a', 'field', null, 'driver');
select test.mk_user('s525_b', 'field', null, 'driver');
update staff_profiles set started_on = app.today() - 200 where user_id in (test.id('s525_a'), test.id('s525_b'));
create function test.s525_at(p_days integer) returns timestamptz language sql stable as $$
  select ((app.today() + p_days)::text || ' 09:00')::timestamp at time zone 'America/Toronto' $$;
insert into field_shift_slots (id, starts_at, ends_at, capacity) values
  (test.id('s525_s1'), test.s525_at(1), test.s525_at(1) + interval '8 hours', 1), (test.id('s525_s5'), test.s525_at(5), test.s525_at(5) + interval '8 hours', 1),
  (test.id('s525_s6'), test.s525_at(6), test.s525_at(6) + interval '8 hours', 1), (test.id('s525_s9'), test.s525_at(9), test.s525_at(9) + interval '8 hours', 1);
insert into field_shift_plans (id, slot_id, staff_id, starts_at, ends_at) values
  (test.id('s525_pa1'), test.id('s525_s1'), test.id('s525_a'), test.s525_at(1), test.s525_at(1) + interval '8 hours'),
  (test.id('s525_pa5'), test.id('s525_s5'), test.id('s525_a'), test.s525_at(5), test.s525_at(5) + interval '8 hours'),
  (test.id('s525_pb6'), test.id('s525_s6'), test.id('s525_b'), test.s525_at(6), test.s525_at(6) + interval '8 hours'),
  (test.id('s525_pb9'), test.id('s525_s9'), test.id('s525_b'), test.s525_at(9), test.s525_at(9) + interval '8 hours');

-- A resigns today, last day in 7 days: both shifts are after today, so both are freed
select app.door(test.id('s525_a'), 'aal1', 'ops_do', 'staff_resign', jsonb_build_object('last_day', app.today() + 7, 'reason', 'Moving'));
select test.eq('both shifts after the request day are freed', (select count(*) from field_shift_plans where staff_id = test.id('s525_a') and cancelled_at is null), 0::bigint);
select test.ok('the slots stay, open with nobody on them', (select count(*) = 2 from field_shift_slots s where s.id in (test.id('s525_s1'), test.id('s525_s5')) and s.cancelled_at is null
  and not exists (select 1 from field_shift_plans p where p.slot_id = s.id and p.cancelled_at is null)));
select test.eq('one To do lists the freed shifts', (select count(*) from tasks where task_type = 'staff_shifts_freed' and dedupe_key = 'staff_shifts_freed:' || test.id('s525_a') || ':' || app.today()), 1::bigint);
select test.ok('the To do says how many', (select title like '2 shifts of %' from tasks where dedupe_key = 'staff_shifts_freed:' || test.id('s525_a') || ':' || app.today()));
select test.throws('nobody puts them on a new shift', format($$select app.field_shift_book(%L, %L, %L)$$, test.id('s525_a'), test.id('s525_s9'), test.id('s525_admin')), 'after the day of the resignation');

-- B: an Admin ends access early: every shift still to come is freed, with one To do
select app.door(test.id('s525_admin'), 'aal2', 'admin_do', 'staff_end', jsonb_build_object('user', test.id('s525_b'), 'reason', 'No show'));
select test.eq('every future shift of the ended person is freed', (select count(*) from field_shift_plans where staff_id = test.id('s525_b') and cancelled_at is null), 0::bigint);
select test.eq('one To do for it', (select count(*) from tasks where task_type = 'staff_shifts_freed' and dedupe_key = 'staff_shifts_freed:' || test.id('s525_b') || ':' || app.today()), 1::bigint);
