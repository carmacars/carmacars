-- 99: migrations 5672 and 5850 (REQ-483): with field_shifts_manual on, every old automatic switch is turned on and nothing is made by
-- itself: no template or covering slot, no standing weekly claim, no claim, no offer of a given-up shift, no shift reminder
-- or "claim your shifts" To do, alert or text. An Admin still puts a person on a shift. Fixtures "s483".
select test.suite('99 req483 manual shifts (5672, 5850)');
select test.mk_user('s483_admin', 'admin');
select test.mk_user('s483_f', 'field', null, 'driver');
select test.mk_user('s483_g', 'field', null, 'driver');
update staff_profiles set started_on = app.today() - 200 where user_id in (test.id('s483_f'), test.id('s483_g'));
select test.eq('the switch is on by default in a new database', (select column_default from information_schema.columns where table_name = 'program_settings' and column_name = 'field_shifts_manual'), 'true');

-- every old switch on: template slots every day, covering slots, a high weekly minimum, quick unclaimed and offer alerts,
-- standing shifts reaching far ahead
update program_settings set field_shifts_manual = true, field_slots_auto = true, field_slots_auto_from = app.today() - 1, field_slots_auto_days = 14,
  field_slot_template = '[{"start": "09:00", "end": "17:00", "every": 1, "anchor": "2026-11-23", "people": 2}]'::jsonb,
  field_min_shifts_week = 5, field_unclaimed_alert_hours = 336, field_offer_alert_hours = 72, field_standing_ahead_days = 14,
  academy_gate = false, staff_agreement_gate = false;
select set_config('app.settings_gen', gen_random_uuid()::text, false);
-- a standing weekly shift made before the switch (an old row) for every weekday
insert into field_standing_shifts (staff_id, weekday, start_time, end_time, created_by)
select test.id('s483_f'), d, time '09:00', time '17:00', test.id('s483_admin') from generate_series(1, 7) d;

create temp table s483_before as select (select count(*) from field_shift_slots) slots, (select count(*) from field_shift_plans) plans,
  (select count(*) from field_shift_offers) offers, (select count(*) from shift_claims) claims, (select count(*) from field_shift_nags) nags,
  (select count(*) from tasks where dedupe_key ~ '^field_(slot_unclaimed|under_min|shift)') todos,
  (select count(*) from app_events where payload ->> 'rule' in ('field_shift_offer', 'field_shift_unclaimed', 'field_slot_unclaimed', 'field_shift_no_one', 'shift_claim_pending')) alerts,
  (select count(*) from phone_outbox where dedupe_key like 'shift_offer:%') texts,
  (select count(*) from app_events where payload ->> 'rule' = 'field_shift_offer') offer_alerts;
grant select on s483_before to public;
select app.job_field_shift_plan(now());
select app.job_field_shift_plan(now() + interval '1 day');
select app.job_field_shift_offers(now());
select test.eq('no slot made by itself with the template and covering switches on', (select count(*) from field_shift_slots) - (select slots from s483_before), 0::bigint);
select test.eq('no shift claimed by itself (standing shifts make nothing)', (select count(*) from field_shift_plans) - (select plans from s483_before), 0::bigint);
select test.eq('no "claim your shifts" or unclaimed To do', (select count(*) from tasks where dedupe_key ~ '^field_(slot_unclaimed|under_min|shift)') - (select todos from s483_before), 0::bigint);
select test.eq('no shift alert', (select count(*) from app_events where payload ->> 'rule' in ('field_shift_offer', 'field_shift_unclaimed', 'field_slot_unclaimed', 'field_shift_no_one', 'shift_claim_pending')) - (select alerts from s483_before), 0::bigint);
select test.eq('no nag', (select count(*) from field_shift_nags) - (select nags from s483_before), 0::bigint);

-- a slot published by hand (the older Field jobs screen) is not filled by the standing shift
select app.field_slot_publish(test.id('s483_admin'), jsonb_build_object('starts_at', (((app.today() + 3)::text || ' 09:00')::timestamp at time zone 'America/Toronto'),
  'ends_at', (((app.today() + 3)::text || ' 17:00')::timestamp at time zone 'America/Toronto'), 'capacity', 2));
create temp table s483_slot as select id from field_shift_slots where starts_at = ((app.today() + 3)::text || ' 09:00')::timestamp at time zone 'America/Toronto' and cancelled_at is null order by created_at desc limit 1;
grant select on s483_slot to public;
select test.eq('a standing shift does not take a published slot', (select count(*) from field_shift_plans where slot_id = (select id from s483_slot)), 0::bigint);
select test.throws('nobody sets a new standing shift', format($$select app.fx_standing_add(%L, '{"weekday": 2, "start": "09:00", "end": "17:00"}'::jsonb)$$, test.id('s483_g')), '%no standing weekly shifts%');

-- no claim and no self-booking
select test.throws('a field person cannot take a slot for themselves', format($$select app.field_shift_book(%L, %L, %L)$$, test.id('s483_f'), (select id from s483_slot), test.id('s483_f')), '%planned by an Admin%');
select test.throws('a field person cannot claim an open slot', format($$select app.shift_claim_make(%L, 'slot_claim', %L::jsonb)$$, test.id('s483_g'), jsonb_build_object('slot', (select id from s483_slot))), '%planned by an Admin%');
select test.eq('no open shift is listed to claim', jsonb_array_length(app.field_my_shifts(test.id('s483_g')) -> 'open'), 0);

-- an Admin puts them on it
select app.field_shift_book(test.id('s483_f'), (select id from s483_slot), test.id('s483_admin'));
select test.eq('an Admin puts them on it', (select count(*) from field_shift_plans where slot_id = (select id from s483_slot) and staff_id = test.id('s483_f') and cancelled_at is null), 1::bigint);

-- the person gives it up: offered to nobody, no alert or text to other staff; the Admins are told once
select app.fx_shift_cancel(test.id('s483_f'), jsonb_build_object('id', (select id from field_shift_plans where slot_id = (select id from s483_slot) and staff_id = test.id('s483_f')), 'reason', 'A family matter'));
select test.eq('a given-up shift makes no offer', (select count(*) from field_shift_offers) - (select offers from s483_before), 0::bigint);
select test.eq('no offer alert to other staff', (select count(*) from app_events where payload ->> 'rule' = 'field_shift_offer') - (select offer_alerts from s483_before), 0::bigint);
select test.eq('no offer text', (select count(*) from phone_outbox where dedupe_key like 'shift_offer:%') - (select texts from s483_before), 0::bigint);
select test.eq('the Admins get one notice that the shift has nobody', (select count(*) from app_events where payload ->> 'rule' = 'field_shift_no_one' and payload ->> 'kind' like 'field_shift_no_one:given_up%'), 1::bigint);
select test.eq('no claim was made', (select count(*) from shift_claims) - (select claims from s483_before), 0::bigint);
update program_settings set field_slots_auto = false;
