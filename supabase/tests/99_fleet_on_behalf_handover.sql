-- 99: migration 6090 (REQ-804): a Fleet VA or an Admin enters a check-out (return) for a field person from the photos they sent.
-- Fixtures start with "fb" and "FB". Uses the helpers of 06 and 09 (test.rq_new, test.b, test.op_confirm, test.op_handover).
select test.suite('99 fleet on behalf handover');
select set_config('app.paper_fixture', 'on', false);
select test.mk_user('fb_admin', 'admin');
select test.mk_user('fb_fleet', 'va', 'fleet');
select test.mk_user('fb_cs', 'va', 'cs');
select test.mk_user('fb_field', 'field');
select test.mk_user('fb_field2', 'field');
select test.mk_owner('fb_o');
select test.mk_vehicle('FBA', 'fb_o');
select test.mk_vehicle('FBB', 'fb_o');
select test.mk_renter('fb_r');
select test.mk_renter('fb_q');
create function test.fb_do(p_user text, p jsonb) returns jsonb language sql as $$
  select public.door(test.id(p_user), 'aal2', 'ops_do', 'handover_one_screen', p) $$;
create function test.fb_local(p interval) returns text language sql stable as $$
  select to_char((now() + p) at time zone 'America/Toronto', 'YYYY-MM-DD HH24:00') $$;
create function test.fb_payload(p_booking text, p_for text) returns jsonb language sql as $$
  select jsonb_build_object('booking', test.b(p_booking), 'kind', 'return', 'odometer_km', 20700, 'fuel_pct', 75,
    'on_behalf_of', case when p_for is null then null else test.id(p_for)::text end,
    'photos', jsonb_build_array(
      jsonb_build_object('bucket', 'condition-photos', 'path', 'bookings/' || test.b(p_booking) || '/one-screen/' || gen_random_uuid() || '.jpg', 'angle', 'dashboard'),
      jsonb_build_object('bucket', 'condition-photos', 'path', 'bookings/' || test.b(p_booking) || '/one-screen/' || gen_random_uuid() || '.jpg', 'angle', 'selfie')),
    'reading', jsonb_build_object('source', 'typed', 'selfie', jsonb_build_object('taken_at', now() - interval '2 days', 'live', false))) $$;

-- two trips on rent
select test.rq_new('fbA', 'fb_r', 'FBA', test.fb_local(interval '50 days'), test.fb_local(interval '52 days'));
select test.op_confirm('fbA', 'fb_r');
select test.op_handover('fbA', 'fb_admin', test.fb_local(interval '50 days'), 20000);
select test.rq_new('fbB', 'fb_q', 'FBB', test.fb_local(interval '60 days'), test.fb_local(interval '62 days'));
select test.op_confirm('fbB', 'fb_q');
select test.op_handover('fbB', 'fb_admin', test.fb_local(interval '60 days'), 20000);
set session_replication_role = replica;
update bookings set pickup_at = date_trunc('minute', now()) - interval '47 hours', handed_over_at = date_trunc('minute', now()) - interval '47 hours',
       return_at = date_trunc('minute', now()) + interval '1 hour', original_return_at = date_trunc('minute', now()) + interval '1 hour', booked_at = now() - interval '9 days'
 where id in (test.b('fbA'), test.b('fbB'));
update condition_reports set performed_at = date_trunc('minute', now()) - interval '47 hours', completed_at = date_trunc('minute', now()) - interval '47 hours'
 where booking_id in (test.b('fbA'), test.b('fbB')) and kind = 'pickup';
set session_replication_role = origin;

select test.eq('the list: Fleet sees the field people, not herself', (select (v @> jsonb_build_array(jsonb_build_object('id', test.id('fb_field'), 'name', 'Fb Field'))) and not (v::text like '%' || test.id('fb_fleet')::text || '%') from (select public.server_handover_field_people(test.id('fb_fleet')) v) x), true);
select test.eq('the list: customer service sees none', public.server_handover_field_people(test.id('fb_cs')), '[]'::jsonb);
select test.throws('customer service cannot enter it for a field person', $$select test.fb_do('fb_cs', test.fb_payload('fbA', 'fb_field'))$$, 'Only an Admin or Fleet');
select test.throws('the person must be field staff', $$select test.fb_do('fb_fleet', test.fb_payload('fbA', 'fb_cs'))$$, 'not active field staff');
select test.throws('not for yourself', $$select test.fb_do('fb_admin', test.fb_payload('fbA', 'fb_admin'))$$, 'not yourself');
-- a job of another field person keeps its owner
insert into field_jobs (booking_id, vehicle_id, kind, status, scheduled_at, assigned_to)
select test.b('fbA'), b.vehicle_id, 'return_check_in', 'scheduled', now() + interval '1 hour', test.id('fb_field2') from bookings b where b.id = test.b('fbA');
select test.throws('a job assigned to another field person is refused', $$select test.fb_do('fb_fleet', test.fb_payload('fbA', 'fb_field'))$$, 'assigned to');
delete from field_jobs where booking_id = test.b('fbA');
insert into field_jobs (booking_id, vehicle_id, kind, status, scheduled_at)
select test.b('fbA'), b.vehicle_id, 'return_check_in', 'scheduled', now() + interval '1 hour' from bookings b where b.id = test.b('fbA');

create temp table fb_r as select test.fb_do('fb_fleet', test.fb_payload('fbA', 'fb_field')) r;
select test.eq('Fleet checks the car out for the field person: returned', (select status::text from bookings where id = test.b('fbA')), 'returned');
select test.eq('the credit is the field person, the audit names Fleet',
  (select (performed_by = test.id('fb_field')) || ':' || (entered_by = test.id('fb_fleet')) from condition_reports where booking_id = test.b('fbA') and kind = 'return'), 'true:true');
select test.eq('the photos are the field person''s',
  (select count(*) from condition_report_photos p join condition_reports c on c.id = p.condition_report_id
    where c.booking_id = test.b('fbA') and c.kind = 'return' and p.uploaded_by = test.id('fb_field')), 2::bigint);
select test.eq('the reading is marked: for the field person, selfie sent not live',
  (select (on_behalf_of = test.id('fb_field')) || ':' || (recorded_by = test.id('fb_fleet')) || ':' || selfie_live || ':' || (staff_note like 'Selfie sent by%') from handover_readings where booking_id = test.b('fbA') and kind = 'return'),
  'true:true:false:true');
select test.ok('no "no fresh capture" note is left on the report', (select coalesce(notes, '') not like '%no fresh capture%' and notes like '%Entered by%' from condition_reports where booking_id = test.b('fbA') and kind = 'return'));
select test.eq('the booking history names both', (select count(*) from booking_events where booking_id = test.b('fbA') and kind = 'handover_taken' and note like '%Fb Field%'), 1::bigint);
select test.eq('the field person is told', (select count(*) from app_events e where e.payload ->> 'rule' = 'handover_on_behalf' and e.payload ->> 'assigned_to' = test.id('fb_field')::text), 1::bigint);
-- without on_behalf_of nothing changes: the caller keeps the credit
create temp table fb_s as select test.fb_do('fb_fleet', test.fb_payload('fbB', null)) r;
select test.eq('without on_behalf_of the caller is credited and nobody entered it for another',
  (select (performed_by = test.id('fb_fleet')) || ':' || (entered_by is null) from condition_reports where booking_id = test.b('fbB') and kind = 'return'), 'true:true');
select test.eq('an unassigned job closed for the field person is theirs', (select (assigned_to = test.id('fb_field'))::text from field_jobs where booking_id = test.b('fbA')), 'true');

-- ================================================================ 6730 (REQ-1120): the handover photo catch-up
create function test.fb_sugg(p_user text, p_mid interval, p_plate text default null, p_weak boolean default false) returns jsonb language sql as $$
  select public.door(test.id(p_user), 'aal2', 'ops_read', 'old_photo_suggest', jsonb_build_object('groups', jsonb_build_array(jsonb_build_object(
    'i', 0, 'from', now() + p_mid - interval '5 minutes', 'to', now() + p_mid + interval '5 minutes', 'mid', now() + p_mid, 'plate', p_plate, 'weak', p_weak)))) -> 'groups' -> 0 $$;
-- fbA and fbB both came back just now (above)
select test.eq('a session at a car already back: its check-out, already recorded, clear match',
  (select (g -> 'options' -> 0 ->> 'booking_number' = (select booking_number from bookings where id = test.b('fbB'))) || ':' || (g -> 'options' -> 0 ->> 'kind') || ':' || (g -> 'options' -> 0 ->> 'needs_record') || ':' || (g ->> 'check')
     from (select test.fb_sugg('fb_field', interval '1 hour', (select plate from vehicles where id = (select vehicle_id from bookings where id = test.b('fbB'))))) x(g)),
  'true:return:false:false');
select test.eq('two check-outs 1 hour apart, no plate: flagged Check (close runner-up)',
  (select (g ->> 'check') || ':' || (g ->> 'check_why') from (select test.fb_sugg('fb_field', interval '0 minutes')) x(g)), 'true:close_runner_up');
select test.eq('a time from the file date is always Check', (select g ->> 'check_why' from (select test.fb_sugg('fb_field', interval '1 hour',
  (select plate from vehicles where id = (select vehicle_id from bookings where id = test.b('fbB'))), true)) x(g)), 'weak_time');
select test.eq('each option carries its flags and deposit word',
  (select (o -> 'flags') ?& array['checkin_not_recorded', 'due_back_days', 'other_open', 'insurer', 'deposit'] from (select test.fb_sugg('fb_field', interval '0 minutes') -> 'options' -> 0) x(o)), true);
select test.eq('nothing near the time: no option, no Check', (select jsonb_array_length(g -> 'options') || ':' || coalesce(g ->> 'check', '') from (select test.fb_sugg('fb_field', interval '-3 years')) x(g)), '0:false');
select test.throws('a renter cannot ask', $$select public.door(test.id('fb_r'), 'aal2', 'ops_read', 'old_photo_suggest', '{"groups": []}'::jsonb)$$, 'Only an Admin');
-- fbB still out a day past its return: the check-out is to record, at half the cost, flagged due back
set session_replication_role = replica;
update bookings set status = 'on_rent', checked_in_at = null, pickup_at = pickup_at - interval '25 hours', handed_over_at = handed_over_at - interval '25 hours',
       return_at = return_at - interval '25 hours' where id = test.b('fbB');
set session_replication_role = origin;
select test.eq('a car still out past its return: its check-out, to record, due back 1 day ago',
  (select (g -> 'options' -> 0 ->> 'kind') || ':' || (g -> 'options' -> 0 ->> 'needs_record') || ':' || (g -> 'options' -> 0 -> 'flags' ->> 'due_back_days')
     from (select test.fb_sugg('fb_field', interval '0 minutes', (select plate from vehicles where id = (select vehicle_id from bookings where id = test.b('fbB'))))) x(g)),
  'return:true:1');

set session_replication_role = replica;
update condition_reports set odometer_km = null, fuel_pct = null where booking_id = test.b('fbA') and kind = 'pickup';
set session_replication_role = origin;
create function test.fb_set(p_user text, p jsonb) returns jsonb language sql as $$
  select public.door(test.id(p_user), 'aal2', 'ops_do', 'catchup_report_set', p) $$;
select test.throws('field staff tag only themselves',
  $$select test.fb_set('fb_field', jsonb_build_object('booking', test.b('fbA'), 'kind', 'pickup', 'done_by', test.id('fb_field2')))$$, 'tag only themselves');
select test.throws('a renter is not tagged',
  $$select test.fb_set('fb_fleet', jsonb_build_object('booking', test.b('fbA'), 'kind', 'pickup', 'done_by', test.id('fb_r')))$$, 'works here');
select test.eq('Fleet tags the field person who did the check-in',
  (select r -> 'set' from (select test.fb_set('fb_fleet', jsonb_build_object('booking', test.b('fbA'), 'kind', 'pickup', 'done_by', test.id('fb_field2')))) x(r)), '["tagged"]'::jsonb);
select test.eq('Tagged to me lists it while the readings are missing',
  (select count(*) from jsonb_array_elements(public.door(test.id('fb_field2'), 'aal2', 'ops_read', 'catchup_tagged', '{}'::jsonb) -> 'rows') r where r ->> 'booking_id' = test.b('fbA')::text), 1::bigint);
select test.eq('the readings read from the photos are set',
  (select (r ->> 'odometer_km') || ':' || (r ->> 'fuel_pct') from (select test.fb_set('fb_field2', jsonb_build_object('booking', test.b('fbA'), 'kind', 'pickup', 'odometer_km', 20010, 'fuel_pct', 88))) x(r)), '20010:88');
select test.eq('a reading on file is never overwritten',
  (select (r -> 'set')::text || ':' || (r ->> 'odometer_km') from (select test.fb_set('fb_fleet', jsonb_build_object('booking', test.b('fbA'), 'kind', 'pickup', 'odometer_km', 99999))) x(r)), '[]:20010');
select test.eq('the history says who added what', (select count(*) from booking_events where booking_id = test.b('fbA') and details ->> 'catchup' = 'true'), 2::bigint);
select test.eq('done: Tagged to me no longer lists it',
  (select count(*) from jsonb_array_elements(public.door(test.id('fb_field2'), 'aal2', 'ops_read', 'catchup_tagged', '{}'::jsonb) -> 'rows') r where r ->> 'booking_id' = test.b('fbA')::text), 0::bigint);

-- ================================================================ REQ-188: the car picked up from its owner, photographed by field staff
create temp table fb_oh as select public.door(test.id('fb_field'), 'aal2', 'ops_do', 'owner_handoff_save', jsonb_build_object(
  'vehicle', test.id('vehicle:FBB'), 'kind', 'pickup_from_owner', 'at', (date '2026-12-01' + time '10:00') at time zone 'America/Toronto', 'odometer_km', 30100, 'fuel_pct', 50,
  'photos', jsonb_build_array(jsonb_build_object('bucket', 'condition-photos', 'path', 'vehicles/' || test.id('vehicle:FBB') || '/owner-handoff/' || test.id('fb_photo1') || '.jpg', 'angle', 'front')))) r;
select test.eq('field staff record a pickup from the owner with its photos, on the car',
  (select h.kind || ':' || jsonb_array_length(h.photos) || ':' || h.odometer_km from vehicle_owner_handoffs h where h.vehicle_id = test.id('vehicle:FBB')), 'pickup_from_owner:1:30100');
select test.eq('Admin reads it on the car', jsonb_array_length(public.door(test.id('fb_admin'), 'aal2', 'ops_read', 'owner_handoffs', jsonb_build_object('vehicle', test.id('vehicle:FBB')))), 1);
select test.eq('the owner reads it on their car', jsonb_array_length(public.server_owner_handoffs(test.id('fb_o'), test.id('vehicle:FBB'))), 1);
select test.throws('customer service does not record one', format($$select public.door(%L, 'aal2', 'ops_do', 'owner_handoff_save', %L)$$, test.id('fb_cs'),
  jsonb_build_object('vehicle', test.id('vehicle:FBB'), 'kind', 'pickup_from_owner', 'photos', '[]'::jsonb)), 'An Admin, Fleet or field staff');

-- ================================================================ REQ-953 (7591): the Unsorted tray of the Camera tab, by role
create function test.fb_tray(p_user text, p_call text, p_name text, p jsonb default '{}') returns jsonb language sql as $$
  select public.door(test.id(p_user), 'aal2', p_call, p_name, p) $$;
create function test.fb_shot(p_user text, p_key text, p_angle text default null) returns jsonb language sql as $$
  select test.fb_tray(p_user, 'ops_do', 'field_tray_add', jsonb_build_object('key', test.id(p_key), 'path', 'field-tray/' || gen_random_uuid() || '.jpg', 'angle', p_angle)) $$;
create function test.fb_put(p_user text, p_photo uuid, p_booking text, p_kind text, p_path text default null) returns jsonb language sql as $$
  select test.fb_tray(p_user, 'ops_do', 'field_tray_assign', jsonb_build_object('id', p_photo, 'booking', (select booking_number from bookings where id = test.b(p_booking)), 'kind', p_kind,
    'path', coalesce(p_path, 'bookings/' || test.b(p_booking) || '/one-screen/' || gen_random_uuid() || '.jpg'))) $$;
select test.fb_shot('fb_field', 'fb_shot1', 'front');
select test.eq('tray: the same shot sent twice is kept once', test.fb_shot('fb_field', 'fb_shot1', 'front') ->> 'duplicate', 'true');
select test.fb_shot('fb_field', 'fb_shot2');
select test.eq('tray: another field person, Fleet and an Admin see it', (select string_agg(test.fb_tray(u, 'ops_read', 'field_tray') ->> 'total', ',') from unnest(array['fb_field2', 'fb_fleet', 'fb_admin']) u), '2,2,2');
select test.throws('tray: a renter cannot read it', $$select test.fb_tray('fb_r', 'ops_read', 'field_tray')$$, 'Only field staff');
select test.throws('tray: an owner cannot read it', $$select test.fb_tray('fb_o', 'ops_read', 'field_tray')$$, 'Only field staff');
select test.throws('tray: customer service cannot read it', $$select test.fb_tray('fb_cs', 'ops_read', 'field_tray')$$, 'Only field staff');
select test.throws('tray: a renter cannot add to it', $$select test.fb_shot('fb_r', 'fb_shot3')$$, 'Only field staff');
select test.throws('tray: a renter cannot ask what waits for a booking', $$select test.fb_tray('fb_r', 'ops_read', 'field_tray_waiting', jsonb_build_object('booking', test.b('fbA'), 'kind', 'pickup'))$$, 'Only field staff');
select test.throws('tray: a file outside the tray is refused', $$select test.fb_tray('fb_field', 'ops_do', 'field_tray_add', jsonb_build_object('key', gen_random_uuid(), 'path', 'bookings/x.jpg'))$$, 'check');
create temp table fb_t as select k.key, t.id from field_tray_photos t join (values ('one', test.id('fb_shot1')), ('two', test.id('fb_shot2'))) k(key, ck) on k.ck = t.client_key;
select test.throws('tray: a renter cannot assign', $$select test.fb_put('fb_r', (select id from fb_t where key = 'one'), 'fbA', 'return')$$, 'Only field staff');
select test.throws('tray: a file of another booking is refused', $$select test.fb_put('fb_field2', (select id from fb_t where key = 'one'), 'fbA', 'return', 'bookings/' || test.b('fbB') || '/one-screen/' || gen_random_uuid() || '.jpg')$$, 'check');
select test.eq('tray: put on a check-out already recorded, it joins that report', test.fb_put('fb_field2', (select id from fb_t where key = 'one'), 'fbA', 'return') ->> 'on_report', 'true');
select test.eq('tray: with its angle, as taken by the person who took it',
  (select p.angle || ':' || (p.uploaded_by = test.id('fb_field')) from field_tray_photos t join condition_report_photos p on p.storage_path = t.assigned_path where t.id = (select id from fb_t where key = 'one')), 'front:true');
select test.throws('tray: an assigned photo is out of reach', $$select test.fb_put('fb_field', (select id from fb_t where key = 'one'), 'fbB', 'return')$$, 'not in the unsorted photos');
select test.throws('tray: and its address too', $$select test.fb_tray('fb_field', 'ops_read', 'field_tray_gate', jsonb_build_object('id', (select id from fb_t where key = 'one'), 'booking', (select booking_number from bookings where id = test.b('fbA')), 'kind', 'return'))$$, 'not in the unsorted photos');
-- a check-in not done yet: the photo waits for it and joins it when it is recorded
select test.rq_new('fbC', 'fb_r', 'FBA', test.fb_local(interval '70 days'), test.fb_local(interval '72 days'));
select test.op_confirm('fbC', 'fb_r');
select test.eq('tray: put on a check-in to come, it waits', test.fb_put('fb_fleet', (select id from fb_t where key = 'two'), 'fbC', 'pickup') ->> 'on_report', 'false');
select test.eq('tray: the check-in screen opens with it', jsonb_array_length(test.fb_tray('fb_field', 'ops_read', 'field_tray_waiting', jsonb_build_object('booking', test.b('fbC'), 'kind', 'pickup'))), 1);
select test.op_handover('fbC', 'fb_admin', test.fb_local(interval '70 days'), 20800);
select test.eq('tray: recorded another way, the photo joins the report once', (select count(*) from field_tray_photos t join condition_report_photos p on p.storage_path = t.assigned_path
  join condition_reports c on c.id = p.condition_report_id where t.id = (select id from fb_t where key = 'two') and c.booking_id = test.b('fbC') and c.kind = 'pickup' and t.attached_at is not null), 1::bigint);
select test.eq('tray: nobody signed in reads the table itself', has_table_privilege('authenticated', 'field_tray_photos', 'select') or has_table_privilege('anon', 'field_tray_photos', 'select'), false);

-- REQ-955 (7591): the guided steps are the Admin's to change, and only a list the screen can show is kept
create function test.fb_steps(p_user text, p jsonb) returns jsonb language sql as $$
  select public.door(test.id(p_user), 'aal2', 'admin_save', 'program_settings', jsonb_build_object('key', 'current', 'values', jsonb_build_object('guided_photo_steps', p))) $$;
select test.fb_steps('fb_admin', '[{"key":"front","label":"Front","how":"Stand back","outline":"front"},{"key":"step_aa","label":"Keys","how":"","outline":""}]');
select test.eq('guided steps: the Admin''s list is what the renter gets', (select public.server_guided_steps() -> 1 ->> 'label'), 'Keys');
select test.throws('guided steps: Fleet cannot change them', $$select test.fb_steps('fb_fleet', null)$$, 'Admin');
select test.throws('guided steps: field staff cannot', $$select test.fb_steps('fb_field', null)$$, 'Admin');
select test.throws('guided steps: a renter cannot', $$select test.fb_steps('fb_r', null)$$, 'Admin');
select test.throws('guided steps: the same step twice is refused', $$select test.fb_steps('fb_admin', '[{"key":"front","label":"A"},{"key":"front","label":"B"}]')$$, 'program_settings_guided_steps_check');
select test.fb_steps('fb_admin', null);
select test.ok('guided steps: emptied, the standard list', public.server_guided_steps() is null);
