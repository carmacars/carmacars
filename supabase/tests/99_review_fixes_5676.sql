-- 99: migration 5676, the fixes from the review of 5670 to 5675. Fixtures "s676".
select test.suite('99 review fixes (5676)');
select test.mk_user('s676_admin', 'admin');
select test.mk_user('s676_f', 'field', null, 'driver');
update staff_profiles set started_on = app.today() - 200, birthday_month = 3, birthday_day = 14 where user_id = test.id('s676_f');
select test.eq('the staff list keeps the birthday', app.door(test.id('s676_admin'), 'aal2', 'admin_read', 'staff_access_facts') -> test.id('s676_f')::text ->> 'birthday', '03-14');
-- a draft slot cannot be booked
insert into field_shift_slots (id, starts_at, ends_at, capacity, published_at) values (test.id('s676_draft'), now() + interval '3 days', now() + interval '3 days 8 hours', 1, null);
select test.throws('a draft slot is not bookable', format($$select app.field_shift_book(%L, %L, %L)$$, test.id('s676_f'), test.id('s676_draft'), test.id('s676_admin')), 'not published');
-- End access with a future end day frees only the shifts after it
create function test.s676_at(p_days integer) returns timestamptz language sql stable as $$ select ((app.today() + p_days)::text || ' 09:00')::timestamp at time zone 'America/Toronto' $$;
insert into field_shift_slots (id, starts_at, ends_at, capacity) values (test.id('s676_s1'), test.s676_at(1), test.s676_at(1) + interval '8 hours', 1), (test.id('s676_s6'), test.s676_at(6), test.s676_at(6) + interval '8 hours', 1);
insert into field_shift_plans (id, slot_id, staff_id, starts_at, ends_at) values
  (test.id('s676_p1'), test.id('s676_s1'), test.id('s676_f'), test.s676_at(1), test.s676_at(1) + interval '8 hours'),
  (test.id('s676_p6'), test.id('s676_s6'), test.id('s676_f'), test.s676_at(6), test.s676_at(6) + interval '8 hours');
select app.staff_access_end(test.id('s676_f'), app.today() + 3);
select test.eq('the shift before the end day stays', (select (cancelled_at is null)::text from field_shift_plans where id = test.id('s676_p1')), 'true');
select test.eq('the shift after the end day is freed', (select (cancelled_at is not null)::text from field_shift_plans where id = test.id('s676_p6')), 'true');
