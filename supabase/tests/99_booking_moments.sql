-- 99: the messages of a booking's start and end, also when nobody recorded the pickup (0430,
-- docs/changes/2026-11-07-booking-moments.md). Fixtures start with "bm" and use example.test and 555 numbers only.
-- app.notify_reminders takes the time, so every check is at a fixed Toronto hour of today (noon unless it says so)
-- and never depends on when the suite runs.
select test.suite('99 booking moments');
update program_settings set field_jobs_auto = false, phone_enabled = true where id = (app.settings()).id;

select test.mk_user('bm_admin', 'admin');
select test.mk_user('bm_fleet', 'va', 'fleet');
select test.mk_user('bm_field', 'field');
update users set phone = '+16475550142' where id = test.id('bm_field');
update users set phone = '+16475550143' where id = test.id('bm_admin');
select test.mk_owner('bm_olive');
select test.mk_vehicle('bm_end', 'bm_olive');
select test.mk_vehicle('bm_unrec', 'bm_olive');
select test.mk_vehicle('bm_soon', 'bm_olive');
select test.mk_vehicle('bm_ins', 'bm_olive');
select test.mk_vehicle('bm_canc', 'bm_olive');
select test.mk_vehicle('bm_ret', 'bm_olive');
select test.mk_vehicle('bm_night', 'bm_olive');
select test.mk_vehicle('bm_started', 'bm_olive');
select test.mk_vehicle('bm_late', 'bm_olive');
select test.mk_vehicle('bm_off', 'bm_olive');
select test.mk_renter('bm_rita');
select test.mk_renter('bm_ivan');
insert into insurers (id, name, billing_email) values (test.id('insurer:bm'), 'Example Insurance BM', 'claims-bm@example.test');

-- today at a Toronto wall-clock time, and that time as text for test.mk_booking
create or replace function test.bm_at(p_hhmm text, p_shift interval default '0'::interval) returns timestamptz language sql stable as $$
  select (((now() at time zone 'America/Toronto')::date + p_hhmm::time) at time zone 'America/Toronto') + p_shift
$$;
create or replace function test.bmt(p_hhmm text, p_shift interval default '0'::interval) returns text language sql stable as $$
  select to_char(test.bm_at(p_hhmm, p_shift) at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI')
$$;
create or replace function test.bm_events(p_code text, p_number text) returns bigint language sql stable as $$
  select count(*) from app_events where code = p_code and entity = 'booking' and entity_id = test.id('booking:' || p_number)
$$;
-- 0970: the one "not back" alert of a booking and its return time
create or replace function test.bm_nb(p_number text) returns bigint language sql stable as $$
  select count(*) from app_events where code = 'staff_alert_urgent' and payload ->> 'rule' = 'booking_not_back' and entity_id = test.id('booking:' || p_number)
$$;

-- confirmed, picked up yesterday by the clock and never recorded, back at 2:30 pm today
select test.mk_booking('BM-END', 'bm_end', 'bm_rita', test.bmt('12:00', '-1 day'), test.bmt('14:30'), 'confirmed');
insert into field_jobs (id, kind, booking_id, vehicle_id, assigned_to, scheduled_at, place)
values (test.id('job:bm-end-return'), 'return_check_in', test.id('booking:BM-END'), test.id('vehicle:bm_end'), test.id('bm_field'), test.bm_at('14:30'), '1 Example Street, Toronto');
-- confirmed, the pickup was at 11:20 and nobody recorded it, out for three days; the field staff member did the handover
select test.mk_booking('BM-UNREC', 'bm_unrec', 'bm_ivan', test.bmt('11:20'), test.bmt('11:20', '3 days'), 'confirmed');
insert into field_jobs (id, kind, booking_id, vehicle_id, assigned_to, scheduled_at, place)
values (test.id('job:bm-unrec'), 'handover', test.id('booking:BM-UNREC'), test.id('vehicle:bm_unrec'), test.id('bm_field'), test.bm_at('11:20'), '1 Example Street, Toronto');
-- confirmed, the pickup at 1:30 pm
select test.mk_booking('BM-SOON', 'bm_soon', 'bm_rita', test.bmt('13:30'), test.bmt('13:30', '2 days'), 'confirmed');
-- on rent, billed to an insurer, back at 1:00 pm: the renter holds the car, so the renter is told
select test.mk_booking('BM-INS', 'bm_ins', 'bm_ivan', test.bmt('12:00', '-2 days'), test.bmt('13:00'), 'on_rent');
update bookings set total_due_at_booking_cents = 50000, bill_to = 'insurer', insurer_id = test.id('insurer:bm'), insurer_claim_number = 'CLM-BM-1',
       insurer_share_cents = 44248, insurer_hst_cents = 5752 where id = test.id('booking:BM-INS');
-- cancelled and returned rentals whose return time passed: nothing
select test.mk_booking('BM-CANC', 'bm_canc', 'bm_rita', test.bmt('12:00', '-2 days'), test.bmt('11:00'), 'cancelled');
select test.mk_booking('BM-RET', 'bm_ret', 'bm_rita', test.bmt('12:00', '-2 days'), test.bmt('11:00'), 'returned');
-- on rent, due back at 11 pm the day before yesterday
select test.mk_booking('BM-NIGHT', 'bm_night', 'bm_ivan', test.bmt('12:00', '-4 days'), test.bmt('23:00', '-2 days'), 'on_rent');
-- confirmed and unrecorded, but the rental-started email already went: no "you're all set" on top
select test.mk_booking('BM-STARTED', 'bm_started', 'bm_ivan', test.bmt('11:00'), test.bmt('11:00', '2 days'), 'confirmed');
select app.ntf_emit('renter_rental_started', 'booking', test.id('booking:BM-STARTED'), 'on_rent', jsonb_build_object('booking_id', test.id('booking:BM-STARTED')));

-- ================================================================ out, for messaging
select test.eq('out: on rent, and confirmed with the pickup passed and nothing recorded; not cancelled, returned or a future pickup',
  (select string_agg(b.booking_number || '=' || app.booking_is_out(b, test.bm_at('12:00')), ' ' order by b.booking_number) from bookings b
    where b.booking_number in ('BM-END', 'BM-UNREC', 'BM-SOON', 'BM-INS', 'BM-CANC', 'BM-RET')),
  'BM-CANC=false BM-END=true BM-INS=true BM-RET=false BM-SOON=false BM-UNREC=true');
select test.eq('out: the status is never changed', (select status::text from bookings where id = test.id('booking:BM-END')), 'confirmed');

-- ================================================================ overnight (yesterday, before everything else)
select app.notify_reminders(test.bm_at('03:00', '-1 day'));
select test.eq('overnight: no late notice to the renter at 3 am, the Admins are told at once',
  test.bm_events('renter_late_return_first', 'BM-NIGHT') || '/' || test.bm_events('renter_return_due', 'BM-NIGHT') || '/' || test.bm_nb('BM-NIGHT'), '0/0/1');
select app.notify_reminders(test.bm_at('07:00', '-1 day'));
select test.eq('overnight: at 7 am T13 alone, not the return time notice and not T14 in the same run',
  test.bm_events('renter_late_return_first', 'BM-NIGHT') || '/' || test.bm_events('renter_return_due', 'BM-NIGHT') || '/' || test.bm_events('renter_late_return_final', 'BM-NIGHT'), '1/0/0');
update app_events set created_at = test.bm_at('07:00', '-1 day') where dedupe_key = 'renter_late_return_first:' || test.id('booking:BM-NIGHT') || ':r' || extract(epoch from test.bm_at('23:00', '-2 days'))::bigint;
select app.notify_reminders(test.bm_at('07:35', '-1 day'));
select test.eq('overnight: T14 half an hour after T13', test.bm_events('renter_late_return_final', 'BM-NIGHT'), 1::bigint);

-- ================================================================ noon
select app.notify_reminders(test.bm_at('12:00'));
select test.eq('return soon: the confirmed booking never recorded as picked up gets "ends at 2:30 pm" 3 hours before',
  test.bm_events('renter_return_soon', 'BM-END'), 1::bigint);
select test.eq('return soon: and not also the 24-hour "ends tomorrow" reminder', test.bm_events('renter_return_reminder', 'BM-END'), 0::bigint);
select test.eq('return soon: the insurer-billed rental still tells the renter', test.bm_events('renter_return_soon', 'BM-INS'), 1::bigint);
select test.eq('pickup soon: "see you at 1:30 pm today", and not the day-before reminder as well',
  test.bm_events('renter_pickup_soon', 'BM-SOON') || '/' || test.bm_events('renter_booking_reminder', 'BM-SOON'), '1/0');
-- 7975: with somebody assigned, "Pickup today" says it all: not a second email at the same moment
insert into field_jobs (kind, booking_id, vehicle_id, scheduled_at, assigned_to) select 'handover', b.id, b.vehicle_id, b.pickup_at, (select user_id from staff_profiles limit 1) from bookings b
 where b.booking_number = 'BM-SOON' and not exists (select 1 from field_jobs j where j.booking_id = b.id and j.kind = 'handover');
update field_jobs set assigned_to = coalesce(assigned_to, (select user_id from staff_profiles limit 1)) where booking_id = test.id('booking:BM-SOON') and kind = 'handover';
update bookings set pickup_at = pickup_at + interval '5 minutes', coverage_confirmed_at = now() where id = test.id('booking:BM-SOON');
select app.notify_reminders(test.bm_at('12:01'));
select test.eq('pickup soon: a moved pickup with somebody assigned and nothing missing gets "Pickup today" only',
  test.bm_events('renter_pickup_soon', 'BM-SOON') || '/' || (test.bm_events('renter_pickup_details', 'BM-SOON') > 0) || '/' || app.ntf_missing_items(test.id('booking:BM-SOON')), '1/true/');
select test.eq('trip started: no "you''re all set" while nobody recorded the handover (7391, REQ-1274: the renter may still be waiting)', test.bm_events('renter_trip_started', 'BM-UNREC'), 0::bigint);
select test.eq('trip started: never after the rental-started email', test.bm_events('renter_trip_started', 'BM-STARTED'), 0::bigint);
select test.eq('cancelled and returned rentals get nothing at their end',
  (select count(*) from app_events where entity = 'booking' and entity_id in (test.id('booking:BM-CANC'), test.id('booking:BM-RET'))
      and code in ('renter_return_soon', 'renter_return_due', 'renter_late_return_first', 'renter_late_return_final', 'renter_return_reminder',
                   'staff_late_return_alert', 'staff_not_back', 'staff_not_back_admin')), 0::bigint);

-- pickup not recorded: one task for Fleet, the field staff member in the app and by text, Fleet in the app; no Admin yet
select test.eq('pickup not recorded: Fleet and the field staff member are told, the Admins not yet',
  (select count(*) filter (where dedupe_key like '%:fleet:%') || '/' || count(*) filter (where dedupe_key like '%:u:' || test.id('bm_field') || ':%')
     from app_events where code = 'staff_pickup_unrecorded' and entity_id = test.id('booking:BM-UNREC'))
  || '/' || test.bm_events('staff_pickup_unrecorded_admin', 'BM-UNREC'), '1/1/0');
select test.eq('pickup not recorded: one Fleet task "Record pickup for BM-UNREC, or mark no-show"',
  (select count(*) || ':' || max(title) || ':' || max(queue) from tasks where booking_id = test.id('booking:BM-UNREC') and task_type = 'pickup_unrecorded' and status = 'open'),
  '1:Record pickup for BM-UNREC, or mark no-show:fleet');
select test.ok('pickup not recorded: the field staff member gets a text with the job link',
  exists (select 1 from phone_outbox where to_number = '+16475550142' and booking_id = test.id('booking:BM-UNREC') and kind = 'staff'
             and body like 'CarmaCars: record the pickup for BM-UNREC%' and body like '%/staff/field/jobs/%'));

-- the same run again: nothing twice
select app.notify_reminders(test.bm_at('12:00'));
select app.notify_reminders(test.bm_at('12:10'));
select test.eq('dedupe: a second and third run send nothing again',
  test.bm_events('renter_return_soon', 'BM-END') || '/' || test.bm_events('renter_trip_started', 'BM-UNREC') || '/'
  || (select count(*) from app_events where code = 'staff_pickup_unrecorded' and entity_id = test.id('booking:BM-UNREC')) || '/'
  || (select count(*) from tasks where booking_id = test.id('booking:BM-UNREC') and task_type = 'pickup_unrecorded')
  || '/' || (select count(*) from phone_outbox where to_number = '+16475550142' and booking_id = test.id('booking:BM-UNREC')), '1/0/2/1/1');

-- the in-app notices and what they link to (the email outbox row of the renter, the field job of the staff member)
select app.process_events(null, test.bm_at('12:10'));
select test.ok('in the app: the field staff member''s notice opens the job',
  exists (select 1 from notifications n where n.user_id = test.id('bm_field') and n.code = 'staff_pickup_unrecorded'
             and n.title = 'Record pickup for BM-UNREC, or mark no-show' and n.url like '%/staff/field/jobs/' || test.id('job:bm-unrec')));
select test.ok('staff alerts never use the email limit: no email row for them',
  not exists (select 1 from notification_outbox where code in ('staff_pickup_unrecorded', 'staff_pickup_unrecorded_admin', 'staff_not_back', 'staff_not_back_admin')));
select test.ok('the renter''s "ends at" email is queued to the renter',
  exists (select 1 from notification_outbox where code = 'renter_return_soon' and booking_id = test.id('booking:BM-END') and to_address = 'bm_rita@example.test'));
select test.eq('the text of "ends at": the time, the place and the Extend link',
  (select (app.sms_text_for(o.code, o.payload, 'renter', o.booking_id) ->> 'body') ~ '^CarmaCars automatic message: booking BM-END ends at 2:30 pm\. .*/account/bookings/BM-END/extend$'
     from notification_outbox o where o.code = 'renter_return_soon' and o.booking_id = test.id('booking:BM-END') limit 1), true);

-- ================================================================ at the return time, then late
select app.notify_reminders(test.bm_at('14:31'));
select test.eq('return time: the renter is not chased inside the 15 minute grace (0970)',
  test.bm_events('renter_return_due', 'BM-END') || '/' || test.bm_events('renter_late_return_first', 'BM-END'), '0/0');
-- REQ-1464 (7890): the renter wrote that they are here: the alert asks to check the car
begin;
insert into phone_activity (thread_id, kind, direction, body, started_at) select (app.phone_thread_for(rn.mobile)).id, 'text', 'in', 'I am already outside', test.bm_at('14:20') from bookings b join renters rn on rn.id = b.renter_id where b.booking_number = 'BM-END';
select test.eq('words that say the car is here, and words that do not', (select string_agg(app.says_here_or_left(x)::text, ',' order by n) from unnest(array['I am already outside', 'I dropped the car off',
  'I parked the car at work, running 2 hours late', 'Keys will be in the box at 8', 'I''m parked at Tim''s, 30 minutes away', 'I am not here yet']) with ordinality u(x, n)), 'true,true,false,false,false,false');
select app.not_back_alerts(test.bm_at('14:46'));
select test.eq('a renter who says they are here is not "not back"', (select count(*) filter (where body like '%the renter says the car is here%Check the car and record the return%') || '/' || count(*) filter (where body like '%not back%')
  from phone_outbox where to_number = '+16475550143' and booking_id = test.id('booking:BM-END') and created_at = now()), '1/0');
rollback;
select app.notify_reminders(test.bm_at('14:46'));
select test.eq('15 minutes late: T13 goes by itself, once (the grace took the return time notice''s place)',
  test.bm_events('renter_late_return_first', 'BM-END') || '/' || test.bm_events('renter_return_due', 'BM-END'), '1/0');
select test.eq('15 minutes late: one alert for the field staff of the return, Fleet and the Admins (0970), the Admin by text with the renter''s phone',
  (select count(*) from app_events where code = 'staff_alert_urgent' and payload ->> 'rule' = 'booking_not_back' and entity_id = test.id('booking:BM-END') and payload ->> 'assigned_to' = test.id('bm_field')::text)
  || '/' || (test.bm_events('staff_not_back_admin', 'BM-END') + test.bm_events('staff_not_back', 'BM-END'))
  || '/' || (select count(*) from phone_outbox where to_number = '+16475550143' and booking_id = test.id('booking:BM-END')
                and body like 'CarmaCars: BM-END not back: due 2:30 pm%' and body like '%call 647-555-0199%'), '1/0/1');
-- REQ-1535 (7959): an automatic staff text waits while the alert on their device is tried, and is not sent once they opened that alert
select app.process_events(5000);
create function test.bm_text(p_user text, p_booking text, p_kind text, p_key text) returns phone_outbox language plpgsql as $$
declare o phone_outbox;
begin
  perform app.staff_text(test.id(p_user), 'CarmaCars: it' || chr(8217) || 's due ' || chr(8212) || ' ' || p_key, test.id('booking:' || p_booking), p_kind, 'bm-1535:' || p_key);
  select * into o from phone_outbox where dedupe_key = 'bm-1535:' || p_key;
  return o;
end $$;
select test.eq('app first: with no alert device the text goes at once, in plain signs',
  (select (o.send_after <= o.created_at) || '/' || o.body from test.bm_text('bm_field', 'BM-END', 'not_back', 'none') o), 'true/CarmaCars: it''s due - none');
insert into push_subscriptions (user_id, kind, platform, endpoint, portal) select test.id(u), 'fcm', 'ios', 'fcm:bm-1535-token-0123456789-' || u, 'field' from unnest(array['bm_field', 'bm_admin']) u;
create temp table bm_1535 as select k, (o).* from (values ('urgent', 'not_back', 'BM-END'), ('normal', 'pickup_unrecorded', 'BM-UNREC'), ('paper', 'handover_unfinished', 'BM-END')) v(k, kind, b), lateral test.bm_text('bm_field', b, kind, k) o;
select test.eq('app first: urgent waits 5 minutes, the rest 10, paperwork an hour', (select string_agg(k || ' ' || round(extract(epoch from send_after - created_at) / 60), ', ' order by send_after) from bm_1535), 'urgent 5, normal 10, paper 60');
create function test.bm_drop(p_key text) returns text language sql as $$ select coalesce(app.text_drop_reason(o), 'sends') from phone_outbox o where dedupe_key = 'bm-1535:' || p_key $$;
update notifications set read_at = null where user_id in (test.id('bm_field'), test.id('bm_admin'));
select test.eq('app first: nobody opened the alert, so both texts go', test.bm_drop('urgent') || '/' || test.bm_drop('normal'), 'sends/sends');
update notifications n set read_at = now() from app_events e where e.id = n.event_id and n.user_id = test.id('bm_field') and e.payload ->> 'rule' = 'booking_not_back' and e.entity_id = test.id('booking:BM-END');
select test.eq('app first: the opened alert stops its own text only', test.bm_drop('urgent') || '/' || test.bm_drop('normal'), 'not sent: they opened the alert in the app or on the website/sends');
update notifications n set read_at = now() where n.user_id = test.id('bm_field') and n.code = 'staff_pickup_unrecorded' and n.entity_id = test.id('booking:BM-UNREC');
select test.ok('app first: and the other one once it is opened', test.bm_drop('normal') like 'not sent: they opened%');
select test.eq('app first: somebody else opening it does not stop the Admin''s text', (select coalesce(app.text_drop_reason(o), 'sends') from test.bm_text('bm_admin', 'BM-END', 'not_back', 'admin') o), 'sends');
insert into user_roles (user_id, role) values (test.id('bm_field'), 'va') on conflict do nothing;
select test.ok('app first: an office person who also does field work gets their jobs on the device, field work alone gets urgent alerts',
  app.push_topics(test.id('bm_field')) @> array['handovers', 'alerts'] and app.push_default_topics('field') @> array['handovers', 'alerts']);
delete from user_roles where user_id = test.id('bm_field') and role::text = 'va';
update push_subscriptions set topics = array['leads'] where endpoint = 'fcm:bm-1535-token-0123456789-bm_field';
select test.eq('app first: a device with this kind of alert turned off is no reason to wait', (select (o.send_after <= o.created_at)::text from test.bm_text('bm_field', 'BM-END', 'not_back', 'off') o), 'true');
select test.eq('app first: a text a person wrote, a renter''s text and a form''s confirmation do not wait',
  (select bool_and(o.send_after <= o.created_at) from (select (app.phone_outbox_put('+16475550142', 'Call me', 'staff', p_by => test.id('bm_admin'))).* union all select (app.phone_outbox_put('+16475550177', 'Hello', 'staff', p_sms_kind => 'contact_confirm')).*) o)::text, 'true');
delete from phone_outbox where dedupe_key like 'bm-1535:%' or (to_number, body) in (('+16475550142', 'Call me'), ('+16475550177', 'Hello'));
delete from push_subscriptions where endpoint like 'fcm:bm-1535-%';
update notifications set read_at = null where user_id in (test.id('bm_field'), test.id('bm_admin'));
-- REQ-1536 (7960): WhatsApp is the same conversation as the texts, and only the door differs
create function test.bm_wa(p_id text, p_number text, p_text text) returns jsonb language sql as $$
  select public.server_phone_event(jsonb_build_object('event_id', 'wa:' || p_id, 'type', 'message.received', 'direction', 'in', 'quo_id', p_id, 'their_number', p_number, 'text', p_text, 'via', 'whatsapp', 'at', now())) $$;
create function test.bm_door(p_number text, p_kind text default 'staff', p_by uuid default null, p_sms text default null) returns jsonb language plpgsql as $$
declare o phone_outbox := app.phone_outbox_put(p_number, 'bm wa ' || gen_random_uuid(), p_kind, p_by => p_by, p_sms_kind => p_sms);
begin return public.server_text_door(o.id); end $$;
create temp table bm_wa_was as select auto_reply_whatsapp a, auto_reply_whatsapp_phone_id p, staff_whatsapp_template t, open_whatsapp_template n from program_settings limit 1;
select test.bm_wa('bm-wa-1', '+16475550171', 'Do you have a Civic this weekend?');
select test.eq('whatsapp: not connected, so our answer goes as a text', test.bm_door('+16475550171') ->> 'via', 'sms');
update program_settings set auto_reply_whatsapp = true, auto_reply_whatsapp_phone_id = '1000000001';
select test.eq('whatsapp: they wrote on WhatsApp, so the answer goes there; who wrote by text gets a text', test.bm_door('+16475550171') ->> 'via' || '/' || (test.bm_door('+16475550142', p_by => test.id('bm_admin')) ->> 'via'), 'whatsapp/sms');
select test.eq('whatsapp: it is in the conversation of their texts, marked', (select string_agg(a.via || ':' || a.direction, ',') from phone_activity a join phone_threads t on t.id = a.thread_id where t.number = '+16475550171'), 'whatsapp:in');
select public.server_phone_event('{"event_id": "bm-sms-1", "type": "message.received", "direction": "in", "quo_id": "bm-sms-1", "their_number": "+16475550171", "text": "I text now"}'::jsonb || jsonb_build_object('at', now() + interval '1 second'));
select test.eq('whatsapp: their last message was a text, so the answer is a text', test.bm_door('+16475550171') ->> 'via', 'sms');
select test.bm_wa('bm-wa-stop', '+16475550172', 'STOP');
select test.eq('whatsapp: STOP there stops everything to that number', (select (opted_out_at is not null)::text from phone_threads where number = '+16475550172'), 'true');
-- a staff alert: WhatsApp first, a text when it is not delivered or refused
update program_settings set staff_whatsapp_template = 'carmacars_staff_alert';
create temp table bm_wa_o as select (app.phone_outbox_put('+16475550142', E'CarmaCars: BM-END\n not back', 'staff', test.id('booking:BM-END'), p_sms_kind => 'not_back', p_dedupe => 'bm-1536:staff')).id;
select test.eq('whatsapp: a staff alert goes there with the approved template, on one line', (select public.server_text_door(id) from bm_wa_o)::text, '{"via": "whatsapp", "params": ["CarmaCars: BM-END not back"], "template": "carmacars_staff_alert"}');
select public.server_phone_sent(jsonb_build_object('id', id, 'ok', true, 'quo_id', 'bm-wa-out', 'via', 'whatsapp')) from bm_wa_o;
select test.eq('whatsapp: sent, and nothing more in the first 5 minutes', app.whatsapp_undelivered(now() + interval '4 minutes') || '/' || (select status || ':' || via from phone_outbox join bm_wa_o using (id)), '0/sent:whatsapp');
select test.eq('whatsapp: not delivered after 5 minutes, it is taken once', app.whatsapp_undelivered(now() + interval '6 minutes') || '/' || app.whatsapp_undelivered(now() + interval '6 minutes'), '1/0');
select test.eq('whatsapp: and it goes as a text', (select status || ':' || via from phone_outbox join bm_wa_o using (id))
  || '/' || (select public.server_text_door(id) ->> 'via' from bm_wa_o), 'queued:sms/sms');
update phone_outbox o set status = 'sent', via = 'whatsapp', whatsapp_failed_at = null, sent_at = now(), quo_message_id = 'bm-wa-out2' from bm_wa_o b where b.id = o.id;
update phone_activity set quo_id = 'bm-wa-out2', status = 'sent' where quo_id = 'bm-wa-out';
select public.server_whatsapp_status('{"id": "bm-wa-out2", "status": "delivered"}');
select test.eq('whatsapp: a delivered one stays', app.whatsapp_undelivered(now() + interval '6 minutes')::text, '0');
select public.server_whatsapp_status('{"id": "bm-wa-out2", "status": "failed", "error": "not on WhatsApp"}');
select test.eq('whatsapp: a refused one goes as a text', (select status || ':' || via from phone_outbox join bm_wa_o using (id)), 'queued:sms');
-- an answer WhatsApp refuses goes as a text, although it is on file as ours; never after STOP
select test.bm_wa('bm-wa-9', '+16475550173', 'Do you have a Civic this weekend?');
create temp table bm_wa_a as select (app.phone_outbox_put('+16475550173', 'bm wa answer', 'auto_reply')).id;
insert into auto_replies (channel, sender, question, answer, status, outbox_id, model) select 'sms', '+16475550173', 'Do you have a Civic this weekend?', 'bm wa answer', 'queued', id, 'rules' from bm_wa_a;
select public.server_phone_sent(jsonb_build_object('id', id, 'ok', true, 'quo_id', 'bm-wa-a1', 'via', 'whatsapp')) from bm_wa_a;
select public.server_whatsapp_status('{"id": "bm-wa-a1", "status": "failed"}');
update phone_outbox o set send_after = now() - interval '1 second' from bm_wa_a a where a.id = o.id;
create temp table bm_wa_due as select app.server_phone_due_pre0096(50) as r;
select test.eq('whatsapp: a refused answer goes as a text', (select status || ':' || via from phone_outbox join bm_wa_a using (id)), 'sending:sms');
update phone_outbox o set status = 'sent', via = 'whatsapp', whatsapp_failed_at = null, quo_message_id = 'bm-wa-a1', sent_at = now() from bm_wa_a a where a.id = o.id;
select test.bm_wa('bm-wa-10', '+16475550173', 'STOP');
select app.whatsapp_to_text(id) from bm_wa_a;
select test.eq('whatsapp: but not once they said STOP', (select status from phone_outbox join bm_wa_a using (id)), 'skipped');
-- Quo refuses texts: WhatsApp goes on, and the text waits
create temp table bm_quo_was as select quo_failed_at, quo_ok_at, quo_probe_at from phone_provider_state;
update phone_provider_state set quo_failed_at = now(), quo_ok_at = null, quo_probe_at = now();
select test.bm_wa('bm-wa-11', '+16475550174', 'Is it open today?');
create temp table bm_wa_q as select (app.phone_outbox_put('+16475550174', 'bm wa open', 'staff', p_by => test.id('bm_admin'))).id as wa, (app.phone_outbox_put('+16475550175', 'bm wa text', 'staff', p_by => test.id('bm_admin'))).id as sms;
update phone_outbox set send_after = now() - interval '1 second' where id in (select wa from bm_wa_q union select sms from bm_wa_q);
create temp table bm_wa_due2 as select app.server_phone_due_pre7336(50) as r;
select test.eq('whatsapp: a pause of Quo holds the texts only', (select (r -> 'texts' @> jsonb_build_array(jsonb_build_object('id', q.wa)))::text || '/' || (r -> 'texts' @> jsonb_build_array(jsonb_build_object('id', q.sms)))::text from bm_wa_due2, bm_wa_q q), 'true/false');
update phone_provider_state s set quo_failed_at = w.quo_failed_at, quo_ok_at = w.quo_ok_at, quo_probe_at = w.quo_probe_at from bm_quo_was w;
delete from auto_replies where sender = '+16475550173';
-- REQ-1555 (8006): an agent can choose WhatsApp for anybody we know; the template opens it, and a text follows when it is not delivered
create function test.bm_api(p_to text, p_by text, p_body text default 'bm wa api') returns text language plpgsql as $$
declare r jsonb;
begin r := app.api_text_send(test.id('bm_admin'), jsonb_build_object('to', p_to, 'body', p_body, 'by', p_by)); return r ->> 'goes_by';
exception when check_violation then return sqlerrm; end $$;
select test.eq('whatsapp: chosen, with no approved template', test.bm_api('+16475550142', 'whatsapp'), 'They did not write on WhatsApp in the last 24 hours, and our template for a first message is not approved yet: send it as a text');
update program_settings set open_whatsapp_template = 'carmacars_message';
select test.eq('whatsapp: chosen for somebody who wrote there, for somebody who did not, as a text, for a stranger, after STOP',
  concat_ws('/', test.bm_api('+16475550174', 'whatsapp'), test.bm_api('+16475550171', 'whatsapp', 'bm wa start'), test.bm_api('+16475550171', null), left(test.bm_api('+16475550176', 'whatsapp'), 26), left(test.bm_api('+16475550172', 'whatsapp'), 21)),
  'whatsapp/whatsapp/text/We do not know this number/This number opted out');
update phone_activity set started_at = now() - interval '3 days' where quo_id in ('bm-wa-1', 'bm-wa-11');
create temp table bm_wa_s as select id from phone_outbox where body = 'bm wa start' and want_whatsapp;
select test.eq('whatsapp: a first message goes in the template', (select public.server_text_door(id)::text from bm_wa_s), '{"via": "whatsapp", "params": ["bm wa start"], "template": "carmacars_message"}');
select test.eq('whatsapp: days after their WhatsApp an answer somebody writes goes there, an automatic one as a text',
  (test.bm_door('+16475550174', p_by => test.id('bm_admin')) ->> 'template') || '/' || (test.bm_door('+16475550174') ->> 'via'), 'carmacars_message/sms');
select public.server_phone_sent(jsonb_build_object('id', id, 'ok', true, 'quo_id', 'bm-wa-s1', 'via', 'whatsapp')) from bm_wa_s;
select test.eq('whatsapp: a first message not delivered in 15 minutes goes as a text, once',
  app.whatsapp_undelivered(now() + interval '14 minutes') || '/' || app.whatsapp_undelivered(now() + interval '16 minutes'), '0/1');
select test.eq('whatsapp: and that door is the text', (select public.server_text_door(id) ->> 'via' from bm_wa_s), 'sms');
update insurers set claims_phone = '+16475550174' where id = test.id('insurer:bm');
select test.eq('whatsapp: an insurer gets no first message there, chosen or as an answer',
  test.bm_api('+16475550174', 'whatsapp') || '/' || (test.bm_door('+16475550174', p_by => test.id('bm_admin')) ->> 'via'), 'An insurer gets no first WhatsApp message: send it as a text or by email/sms');
update insurers set claims_phone = null where id = test.id('insurer:bm');
-- one reader for a staff member's photos: the linked phone, while its link works
update users set phone = '+16475550142' where id = test.id('bm_field') and phone is distinct from '+16475550142';
select public.server_wa_link_seen();
create temp table bm_wa_r as select public.server_whatsapp_linked_reads('+16475550142') as staff, public.server_whatsapp_linked_reads('+16475550174') as other;
update phone_provider_state set wa_link_seen_at = now() - interval '4 minutes';
select test.eq('whatsapp: the linked phone reads staff photos only, and Telnyx takes them when the link is silent',
  (select staff || '/' || other from bm_wa_r) || '/' || public.server_whatsapp_linked_reads('+16475550142'), 'true/false/false');
update phone_provider_state set wa_link_seen_at = null;
select test.ok('whatsapp: only the server asks for the door and reports', not has_function_privilege('authenticated', 'public.server_text_door(uuid)', 'execute') and not has_function_privilege('anon', 'public.server_whatsapp_status(jsonb)', 'execute'));
update program_settings set auto_reply_whatsapp = w.a, auto_reply_whatsapp_phone_id = w.p, staff_whatsapp_template = w.t, open_whatsapp_template = w.n from bm_wa_was w;
delete from phone_activity where quo_id like 'bm-wa-%' or quo_id = 'bm-sms-1';
delete from phone_outbox where body like 'bm wa %' or dedupe_key = 'bm-1536:staff';
select app.job_ops_watch(test.bm_at('14:46'));
select test.eq('late: "pickup not recorded" is open for the confirmed booking, so no "not back" To do is made beside it (7997)',
  (select bool_or(t.task_type like 'pickup_unrecorded%' and t.status = 'open') || '/' || count(*) filter (where t.task_type = 'late_return') from tasks t where t.booking_id = test.id('booking:BM-END')), 'true/0');
-- T14 two hours late, never in the same run as T13
update app_events set created_at = test.bm_at('14:46') where dedupe_key = 'renter_late_return_first:' || test.id('booking:BM-END') || ':r' || extract(epoch from test.bm_at('14:30'))::bigint;
select app.notify_reminders(test.bm_at('16:31'));
select test.eq('2 hours late: T14 goes by itself, once', test.bm_events('renter_late_return_final', 'BM-END'), 1::bigint);
select app.notify_reminders(test.bm_at('16:40'));
select test.eq('2 hours late: and not twice', test.bm_events('renter_late_return_final', 'BM-END'), 1::bigint);

-- an extension moves the return: the short reminder goes again for the new time
set session_replication_role = replica;
update bookings set return_at = test.bm_at('19:00') where id = test.id('booking:BM-END');
set session_replication_role = origin;
select app.notify_reminders(test.bm_at('16:45'));
select test.eq('a new return time arms "ends at" again', test.bm_events('renter_return_soon', 'BM-END'), 2::bigint);

-- ================================================================ escalation and closing
select app.notify_reminders(test.bm_at('14:25'));
select test.eq('pickup not recorded after 3 hours: the Admins are told, with an Admin task',
  test.bm_events('staff_pickup_unrecorded_admin', 'BM-UNREC') || '/'
  || (select count(*) from tasks where booking_id = test.id('booking:BM-UNREC') and task_type = 'pickup_unrecorded_admin' and status = 'open' and queue = 'fleet'), '1/1');
insert into booking_cancellations (booking_id, received_at, cancelled_by, reason) values (test.id('booking:BM-UNREC'), now(), 'renter', 'renter_request');
update bookings set status = 'cancelled' where id = test.id('booking:BM-UNREC');
select test.eq('the booking is cancelled: both tasks close themselves',
  (select string_agg(status, ',' order by task_type) from tasks where booking_id = test.id('booking:BM-UNREC') and task_type like 'pickup_unrecorded%'), 'cancelled,cancelled');

-- the late panel's T13 button for a confirmed booking past its return time (it used to say the car is not late)
select test.mk_booking('BM-LATE', 'bm_late', 'bm_rita', to_char((now() - interval '2 days') at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI'),
                       to_char((now() - interval '20 minutes') at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI'), 'confirmed');
create temp table bm_t13 as select app.late_action(test.id('bm_fleet'), test.id('booking:BM-LATE'), 't13') ->> 'already_sent' as first;
select test.eq('late panel: T13 by hand for a booking nobody recorded as picked up, and a second press sends nothing',
  (select first from bm_t13) || '/' || (app.late_action(test.id('bm_fleet'), test.id('booking:BM-LATE'), 't13') ->> 'already_sent'), 'false/true');
select test.eq('late panel: one T13', test.bm_events('renter_late_return_first', 'BM-LATE'), 1::bigint);
select app.notify_reminders(now());
select test.eq('late panel: the job never sends T13 again after the button', test.bm_events('renter_late_return_first', 'BM-LATE'), 1::bigint);
select test.eq('late panel: the confirmed booking counts as late, and the panel says the pickup is not recorded',
  (select (x ->> 'late') || '/' || (x ->> 'pickup_unrecorded') from app.late_panel(test.id('booking:BM-LATE')) x), 'true/true');

-- REQ-1529 (7997): a pickup and a return nobody recorded, over six hours of jobs and sweeps: one To do stays, none is made again
select test.mk_vehicle('bm_hours', 'bm_olive');
select test.mk_booking('BM-HOURS', 'bm_hours', 'bm_ivan', to_char((now() - interval '2 days') at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI'),
                       to_char((now() - interval '5 hours') at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI'), 'confirmed');
do $$ begin
  for h in 0..5 loop
    perform app.job_presumed_out(now() + h * interval '1 hour'); perform app.job_ops_watch(now() + h * interval '1 hour'); perform app.job_todo_sweep_pre7310(now() + h * interval '1 hour');
  end loop;
end $$;
select test.eq('every hour: one open To do for the trip nobody recorded, and none was made twice',
  (select count(*) filter (where t.status = 'open') || '/' || max(t.task_type) filter (where t.status = 'open') || '/' || (count(*) - count(distinct t.task_type))
     from tasks t where t.booking_id = test.id('booking:BM-HOURS') and app.todo_family_rank(t.task_type, 'confirmed') is not null), '1/pickup_unrecorded_admin/0');
select test.eq('every hour: data health names a To do the site closes and makes again, not one staff answered',
  (select count(*) from app.job_alert_faults(now()) where kind = 'made_again'), 0::bigint);
insert into tasks (queue, task_type, title, status, dedupe_key, booking_id, completion_note)
  select 'fleet', 'late_return', 'BM again', 'cancelled', 'bm-again:' || k, test.id('booking:BM-HOURS'), n
    from (values ('merged', 'Merged into "x"'), ('staff', 'Staff already called or texted back (Jan 1): closed by itself')) v(k, n), generate_series(1, 3);
select test.eq('every hour: the fault is one line that opens the booking',
  (select string_agg(line || ' ' || path, ';') from app.job_alert_faults(now()) where kind = 'made_again'),
  'BM again: this To do closed and was made again 3 times in six hours /admin/bookings/BM-HOURS');
delete from tasks where title = 'BM again';
-- REQ-1529 (7999): every To do reads like a person wrote it, whoever makes it; a crash report keeps its words
select test.eq('a To do title is one a person would write: a job without a name, the checks of the day',
  app.job_word('other') || '/' || (select count(*) from tasks where task_type in ('opening_checks', 'closing_checks') and title ~ '\d{4}-\d{2}-\d{2}'), 'Job/0');
insert into tasks (queue, task_type, title, detail) values ('admin', 'bm_plain', 'Due 2027-01-05 at 09:00 PM', 'Call before 2027-01-04, 08:30 am. Ref r:2027-01-04-x'), ('admin', 'site_alert', 'BM crash 2027-01-05', null),
  ('admin', 'bm_plain', 'The field return_at is empty', null), ('admin', 'bm_plain', 'Write to bm_ivan.smith@example.test, see my_file.pdf', null);
select test.eq('a To do: date and time in words, a key and a crash report as they came',
  (select string_agg(title || '|' || coalesce(detail, ''), ';' order by title) from tasks where title like 'BM crash%' or title like 'Due %' and task_type = 'bm_plain'),
  'BM crash 2027-01-05|;Due Jan 5, 2027 at 9:00 pm|Call before Jan 4, 2027, 8:30 am. Ref r:2027-01-04-x');
select test.eq('data health names the To do whose title is still a field name, only that one',
  (select string_agg(line, ';') from app.job_alert_faults(now()) where kind = 'odd_title'), '"The field return_at is empty": this To do title is not written for a person');
delete from tasks where task_type = 'bm_plain' or title = 'BM crash 2027-01-05';
select count(app.insurer_call_todo('00000000-0000-4000-8000-000000007999', 'They said 2027-01-05 at 09:00 PM')) from generate_series(1, 3);
select test.eq('a To do: the same line from a call is added once, in plain words',
  (select detail from tasks where dedupe_key = 'insurer_call:00000000-0000-4000-8000-000000007999'), E'Number: \nThey said Jan 5, 2027 at 9:00 pm');
delete from tasks where dedupe_key = 'insurer_call:00000000-0000-4000-8000-000000007999';

-- REQ-1563 (8018): a To do closes by itself once its question is answered or nobody can act on it, and stays while it is open
select test.mk_vehicle('bm_self', 'bm_olive');
select test.mk_vehicle('bm_gone', 'bm_olive');
select test.mk_booking('BM-SELF', 'bm_self', 'bm_ivan', to_char((now() - interval '9 days') at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI'),
                       to_char((now() + interval '5 days') at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI'), 'confirmed');
select test.mk_booking('BM-GONE', 'bm_gone', 'bm_ivan', to_char((now() - interval '9 days') at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI'),
                       to_char((now() - interval '2 days') at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI'), 'confirmed');
set session_replication_role = replica;
update bookings set status = 'on_rent', bill_to = 'renter', deposit_cents = 50000, deposit_waived_at = null where booking_number = 'BM-SELF';
update bookings set status = 'on_rent' where booking_number = 'BM-GONE';
insert into tasks (queue, task_type, title, detail, booking_id, vehicle_id, dedupe_key, due_at)
  select 'cs', x.k, 'BS ' || b.booking_number || ' ' || x.k || coalesce(' ' || x.n, ''), x.d, b.id, b.vehicle_id,
         case when x.k = 'rolling_week_due' then 'rolling_week_due:' || b.id || ':' || coalesce(x.n, extract(epoch from b.return_at)::bigint::text) end, now()
    from bookings b, (values ('late_return', null, null), ('past_trip_open', null, null), ('rolling_week_due', null, null), ('rolling_week_due', '5', null), ('rolling_week_due', '5:owed', null),
                             ('cover_buy', null, null), ('card_name_review', null, null), ('deposit_hold_lapsed', null, null),
                             ('live_rental_coverage', null, null), ('live_rental_deposit', null, null)) x(k, n, d)
   where b.booking_number in ('BM-SELF', 'BM-GONE');
insert into tasks (queue, task_type, title, detail, created_at) values
  ('cs', 'auto_reply_handoff', 'BS mail answered', 'From bm_asked@example.test. The automatic answer was not used: x. Reply in the inbox.', now() - interval '1 day'),
  ('cs', 'auto_reply_handoff', 'BS mail waits', 'From bm_waits@example.test. The automatic answer was not used: x. Reply in the inbox.', now() - interval '1 day'),
  ('cs', 'auto_reply_handoff', 'BS mail old', 'From bm_old@example.test. The automatic answer was not used: x. Reply in the inbox.', now() - interval '15 days');
insert into app_events (code, entity, payload) values ('sales_lead_reply', 'lead', '{"to": "bm_asked@example.test", "answer": "Yes"}');
set session_replication_role = origin;
create or replace function test.bm_self() returns text language sql stable as $$
  select string_agg(substr(t.title, 4), ', ' order by t.title) from app.dh_resolved_tasks_8018() d join tasks t on t.id = d.task_id where t.title like 'BS %' $$;
select test.eq('closes itself: a late return and a week settled by the new return time, an email answered; a rental still late keeps both', test.bm_self(),
  'BM-GONE rolling_week_due 5, BM-SELF late_return, BM-SELF past_trip_open, BM-SELF rolling_week_due 5, mail answered');
set session_replication_role = replica;
update bookings set status = 'returned' where booking_number = 'BM-GONE';
update bookings set bill_to = 'insurer', insurer_id = test.id('insurer:bm'), deposit_waived_at = now(), deposit_waived_by = test.id('bm_admin'), deposit_waived_reason = 'x' where booking_number = 'BM-SELF';
set session_replication_role = origin;
select test.eq('closes itself: after the return with no plan charged, the insurer pays, the deposit waived; money still owed stays', test.bm_self(),
  'BM-GONE card_name_review, BM-GONE cover_buy, BM-GONE rolling_week_due, BM-GONE rolling_week_due 5, BM-SELF deposit_hold_lapsed, BM-SELF late_return, BM-SELF live_rental_coverage, BM-SELF live_rental_deposit, BM-SELF past_trip_open, BM-SELF rolling_week_due 5, mail answered');
delete from tasks where title = 'BS BM-SELF rolling_week_due';   -- the sweep keeps one of two of a kind
select app.job_todo_sweep_pre7310(now());
select test.eq('the sweep closes them with the reason; the email nobody answered stays for 14 days',
  (select string_agg(t.title || ': ' || t.completion_note, '; ' order by t.title) from tasks t where t.title in ('BS mail answered', 'BS mail old', 'BS BM-GONE cover_buy')) || '/' ||
  (select string_agg(t.title, ', ' order by t.title) from tasks t where t.title like 'BS %' and t.status = 'open' and (t.title like '%owed' or t.title like '%mail%' or t.task_type = 'card_name_review')),
  'BS BM-GONE cover_buy: The booking is over (returned): closed by itself; BS mail answered: The email is answered: closed by itself; BS mail old: Expired: nobody needed it after 14 days'
  || '/BS BM-GONE rolling_week_due 5:owed, BS BM-SELF card_name_review, BS BM-SELF rolling_week_due 5:owed, BS mail waits');
delete from tasks where title like 'BS %';

-- ================================================================ switches
update program_settings set notify_return_soon = false where id = (app.settings()).id;
select test.mk_booking('BM-OFF', 'bm_off', 'bm_ivan', test.bmt('12:00', '-1 day'), test.bmt('20:00'), 'on_rent');
select app.notify_reminders(test.bm_at('18:00'));
select test.eq('a moment switched off in Settings is not sent', test.bm_events('renter_return_soon', 'BM-OFF'), 0::bigint);
update program_settings set notify_return_soon = true where id = (app.settings()).id;
select test.ok('every new moment has its text, on, in Settings > Text alerts',
  (select count(*) from sms_templates where enabled and code in ('renter_pickup_soon', 'renter_trip_started', 'renter_return_soon', 'renter_return_due')) = 4);

-- ================================================================ REQ-1475 (7952): a pickup text says it is automatic, the exact place, the car and one return time
select test.ok('REQ-1475: ' || c.code || ' says it is automatic, where, which car and when', t.body like '%CarmaCars automatic message%' and position(app.booking_leg_place(b.id, 'pickup') in t.body) > 0
    and position(app.vehicle_name(b.vehicle_id) in t.body) > 0 and t.body !~ '[{}]', t.body)
  from bookings b, unnest(array['renter_booking_confirmed', 'renter_booking_reminder', 'renter_pickup_soon', 'renter_pickup_details']) c(code),
       lateral (select app.sms_text_for(c.code, app.ntf_booking(b.id), 'renter', b.id) ->> 'body' as body) t where b.id = test.id('booking:BM-OFF');
select test.ok('REQ-1475: an extension is priced as the extra time only, with the new return',
  (app.sms_text_for('renter_extension_approved', '{"new_return_date": "Mon, Jan 11", "new_return_time": "2:00 pm", "extension_amount": "$120.00"}', 'renter', test.id('booking:BM-OFF')) ->> 'body')
    like '%until Mon, Jan 11 at 2:00 pm. To pay now, for the extra time only: $120.00%');
select test.ok('REQ-1475: a changed price says when the car is due back (8030)',
  (app.sms_text_for('renter_price_changed', app.ntf_booking(b.id) || '{"new_total": "$500.00", "old_total": "$450.00", "money_text": ""}', 'renter', b.id) ->> 'body') ~ ' Return [A-Z][^{}]* at [0-9]+:[0-9]{2} [ap]m\.')
  from bookings b where b.id = test.id('booking:BM-OFF');
select test.eq('REQ-1475: the answers written in code say that they are automatic (8030)',
  (select count(*) from unnest(array['app.inbound_ack(jsonb)', 'app.lead_first_touch()', 'app.request_first_touch()', 'app.contact_confirm(text,text,text,text,text)']) f
    where pg_get_functiondef(f::regprocedure) like '%it''''s CarmaCars'''' automatic reply. %'), 4::bigint);
select test.ok('REQ-1475: a message a person wrote is not called automatic', (app.sms_text_for('renter_staff_message', '{}', 'renter', test.id('booking:BM-OFF')) ->> 'body') not like '%automatic%');

-- ================================================================ REQ-1475 (8047): the caller card shows the booking that is on, not an older open request
select test.mk_renter('bm_cora');
select test.mk_booking('BM-OLDASK', 'bm_end', 'bm_cora', test.bmt('12:00', '20 days'), test.bmt('12:00', '22 days'), 'requested');
select test.mk_booking('BM-IS-ON', 'bm_unrec', 'bm_cora', test.bmt('12:00', '30 days'), test.bmt('12:00', '32 days'), 'confirmed');
select test.eq('REQ-1475: a caller''s confirmed booking comes before an open request for earlier dates (8047)', app.caller_booking(test.id('renter:bm_cora')), test.id('booking:BM-IS-ON'));

-- ================================================================ REQ-1134 (6557): due-back reminders by text as well as email
-- Ivan has a mobile on his renter record and never verified a phone: the urgent due-back text still goes, to that mobile
update program_settings set sms_alerts_enabled = true, email_production_ready = true where id = (app.settings()).id;
select test.eq('6557: the due-back types keep their text', (select string_agg(app.channel_policy_for(c), ',' order by c)
  from unnest(array['renter_balance_overdue', 'renter_return_reminder', 'renter_return_soon', 'renter_return_due']) c), 'both,both,both,both');
select test.eq('6557: an urgent type reaches the renter''s mobile on record; a plain type does not',
  (app.notify_reach_for('renter_return_due', test.id('bm_ivan'), 'renter', test.id('renter:bm_ivan')) ->> 'phone') || '/'
  || coalesce(app.notify_reach_for('renter_offer_ready', test.id('bm_ivan'), 'renter', test.id('renter:bm_ivan')) ->> 'phone', 'none'), '+16475550199/none');
select app.ntf_emit('renter_return_due', 'booking', test.id('booking:BM-OFF'), 'req-due-text', jsonb_build_object('booking_id', test.id('booking:BM-OFF')));
select app.process_events(null, test.bm_at('20:01'));
select test.eq('6557: "your return time is now" goes by email and by text to the mobile on record',
  (select count(*) from notification_outbox o where o.code = 'renter_return_due' and o.booking_id = test.id('booking:BM-OFF') and o.sms_planned and o.to_address = 'bm_ivan@example.test')
  || '/' || (select count(*) from phone_outbox p where p.booking_id = test.id('booking:BM-OFF') and p.to_number = '+16475550199' and p.sms_kind = 'renter_return_due'), '1/1');
update renters set sms_opt_out_at = now() where id = test.id('renter:bm_ivan');
select test.ok('6557: a renter who replied STOP gets no text', app.notify_reach_for('renter_return_due', test.id('bm_ivan'), 'renter', test.id('renter:bm_ivan')) ->> 'phone' is null);
update renters set sms_opt_out_at = null where id = test.id('renter:bm_ivan');
update program_settings set sms_alerts_enabled = false, email_production_ready = false where id = (app.settings()).id;
select test.mk_renter('bm_mia');
select test.eq('6557: no marketing to a renter with a car out; a renter with no booking still gets it',
  app.marketing_hold_renter('bm_rita@example.test') || '/' || app.marketing_hold_renter('bm_mia@example.test') || '/' || app.marketing_can_email('bm_rita@example.test'),
  'true/false/false');

-- REQ-1529 (7994): a To do writes a time, a day and a caller's words as a person does, and ends with its lead
select test.eq('REQ-1529: times, days and quotes read right', app.alert_plain('Ends Jan 3, 03:00 PM, paid to 2026-12-31. At 10:05 am /x?from=2026-12-31') || app.quoted('Call me. ') || app.quoted('Hi'),
  'Ends Jan 3, 3:00 pm, paid to Dec 31, 2026. At 10:05 am /x?from=2026-12-31"Call me.""Hi".');
select test.eq('REQ-1529: no function writes 03:00 pm', (select count(*) from pg_proc where prokind = 'f' and pronamespace in ('app'::regnamespace, 'public'::regnamespace) and prosrc ~ '(?<!FM)HH12:MI [aA][mM]'), 0::bigint);
with l as (insert into leads (kind, name, email, message, payload, source, status, handled_at)
  values ('contact', 'Sam Ends', 'bm_ends@example.test', 'Ends', '{}'::jsonb, 'expiring_booking', 'closed', now()) returning id)
insert into tasks (task_type, queue, title, related_table, related_id, dedupe_key) select 'expiring_booking_lead', 'sales', 'Offer Sam an extension', 'leads', l.id, 'bm-ends' from l;
select app.job_expiring_booking_leads(test.bm_at('20:02'));
select test.eq('REQ-1529: the rental was extended: its offer To do is done', (select status from tasks where dedupe_key = 'bm-ends'), 'done');
