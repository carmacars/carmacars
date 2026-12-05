-- 99: migration 5672 (REQ-483): with field_shifts_manual on, the old automatic switches (template slots, standing claims, offers,
-- a person taking a slot) make nothing; an Admin still puts a person on a shift. Fixtures "s483".
select test.suite('99 req483 manual shifts (5672)');
select test.mk_user('s483_admin', 'admin');
select test.mk_user('s483_f', 'field', null, 'driver');
update staff_profiles set started_on = app.today() - 200 where user_id = test.id('s483_f');
update program_settings set field_shifts_manual = true, field_slots_auto = true;
select test.eq('the switch is on by default in a new database', (select column_default from information_schema.columns where table_name = 'program_settings' and column_name = 'field_shifts_manual'), 'true');
create temp table s483_before as select (select count(*) from field_shift_slots) slots, (select count(*) from field_shift_plans) plans;
grant select on s483_before to public;
select app.job_field_shift_plan(now());
select app.job_field_shift_offers(now());
select test.eq('no slot made by itself with the old auto switch on', (select count(*) from field_shift_slots) - (select slots from s483_before), 0::bigint);
select test.eq('no shift claimed by itself', (select count(*) from field_shift_plans) - (select plans from s483_before), 0::bigint);
insert into field_shift_slots (id, starts_at, ends_at, capacity) values (test.id('s483_slot'), now() + interval '3 days', now() + interval '3 days 8 hours', 1);
select test.throws('a field person cannot take a slot for themselves', format($$select app.field_shift_book(%L, %L, %L)$$, test.id('s483_f'), test.id('s483_slot'), test.id('s483_f')), 'planned by an Admin');
select app.field_shift_book(test.id('s483_f'), test.id('s483_slot'), test.id('s483_admin'));
select test.eq('an Admin puts them on it', (select count(*) from field_shift_plans where slot_id = test.id('s483_slot') and staff_id = test.id('s483_f') and cancelled_at is null), 1::bigint);
update program_settings set field_slots_auto = false;
