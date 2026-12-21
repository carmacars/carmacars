-- 99: meetings between Admins and staff, and with owner leads (migration 6040, REQ-787).
-- Hours and clashes, book, move, cancel, the staff and the lead invites (.ics REQUEST, update, CANCEL), the lead's booking
-- page, the guest join, the call room, reminders. Made-up people at example.test; fixtures start with "mtg_".
select test.suite('99 meetings (REQ-787)');
create temp table mtg_cat as select code, template_html, template_text from notification_catalogue
 where code in ('staff_calendar_invite', 'staff_calendar_cancelled', 'owner_lead_meeting_booked', 'owner_lead_meeting_cancelled', 'owner_lead_meeting_reminder', 'owner_lead_meeting_link');
-- the deploy loads the templates; here a stand-in so the sweeps send
update notification_catalogue set template_html = '<p>x</p>', template_text = 'x' where code in (select code from mtg_cat);
select test.mk_user('mtg_admin', 'admin');
select test.mk_user('mtg_cs', 'va', 'cs');
select test.mk_user('mtg_fleet', 'va', 'fleet');
select test.mk_user('mtg_owner', 'owner');
insert into leads (id, kind, name, email, phone, status, assigned_to)
values (test.id('mtg_lead'), 'owner_program', 'Dana Example', 'dana.mt@example.test', '+14165550142', 'contacted', test.id('mtg_admin'));
create function test.mtg_do(p_who text, p_name text, p jsonb) returns jsonb language sql as $$ select public.door(test.id(p_who), 'aal2', 'ops_do', p_name, p) $$;
create function test.mtg_read(p_who text, p_name text, p jsonb default '{}') returns jsonb language sql as $$ select public.door(test.id(p_who), 'aal2', 'ops_read', p_name, p) $$;
-- next Monday 10:00 Toronto, and that week's Tuesday (inside the default hours: Monday to Friday, 9 to 5)
create function test.mtg_at(p_days integer, p_time text) returns timestamptz language sql stable as $$
  select ((date_trunc('week', now() at time zone 'America/Toronto')::date + 7 + p_days) + p_time::time) at time zone 'America/Toronto' $$;

-- who may use it
select test.throws('an owner has no meetings', $$select test.mtg_read('mtg_owner', 'meetings')$$, '%Admins and staff%');
select test.eq('a staff member reads the page', (test.mtg_read('mtg_cs', 'meetings') ->> 'scope'), 'mine');
select test.ok('...the people list has the Admin and not themselves', (select bool_or(x ->> 'user_id' = test.id('mtg_admin')::text) and not bool_or(x ->> 'user_id' = test.id('mtg_cs')::text)
  from jsonb_array_elements(test.mtg_read('mtg_cs', 'meetings') -> 'people') x));

-- hours
select test.ok('no hours set: Monday 10:00 is free', app.meeting_in_hours(test.id('mtg_cs'), test.mtg_at(0, '10:00'), test.mtg_at(0, '10:30')));
select test.ok('...Saturday is not', not app.meeting_in_hours(test.id('mtg_cs'), test.mtg_at(5, '10:00'), test.mtg_at(5, '10:30')));
select test.throws('overlapping blocks are refused', $$select test.mtg_do('mtg_fleet', 'meeting_hours_set', '{"hours":[{"weekday":2,"from":"09:00","to":"12:00"},{"weekday":2,"from":"11:00","to":"13:00"}]}')$$, '%overlap%');
select test.throws('an end before the start is refused', $$select test.mtg_do('mtg_fleet', 'meeting_hours_set', '{"hours":[{"weekday":2,"from":"12:00","to":"09:00"}]}')$$, '%after its start%');
select test.lives('fleet works Tuesday mornings only', $$select test.mtg_do('mtg_fleet', 'meeting_hours_set', '{"hours":[{"weekday":2,"from":"09:00","to":"12:00"}]}')$$);
select test.ok('...Monday is no longer free for them', not app.meeting_in_hours(test.id('mtg_fleet'), test.mtg_at(0, '10:00'), test.mtg_at(0, '10:30')));
select test.ok('...Tuesday 11:30 to noon is', app.meeting_in_hours(test.id('mtg_fleet'), test.mtg_at(1, '11:30'), test.mtg_at(1, '12:00')));
select test.ok('...Tuesday 11:45 to 12:15 is not', not app.meeting_in_hours(test.id('mtg_fleet'), test.mtg_at(1, '11:45'), test.mtg_at(1, '12:15')));
select test.ok('free times with fleet are only on Tuesday mornings', (select bool_and(extract(isodow from (x #>> '{}')::timestamptz at time zone 'America/Toronto') = 2)
  from jsonb_array_elements(test.mtg_read('mtg_cs', 'meeting_slots', jsonb_build_object('people', jsonb_build_array(test.id('mtg_fleet')))) -> 'slots') x));

-- book
select test.throws('a meeting needs someone else', format($s$select test.mtg_do('mtg_cs', 'meeting_book', %L)$s$,
  jsonb_build_object('title', 'Alone', 'mode', 'video', 'starts_at', test.mtg_at(0, '10:00'))), '%at least one person%');
select test.throws('outside fleet''s hours is refused', format($s$select test.mtg_do('mtg_cs', 'meeting_book', %L)$s$,
  jsonb_build_object('title', 'Fleet sync', 'mode', 'video', 'starts_at', test.mtg_at(0, '10:00'), 'people', jsonb_build_array(test.id('mtg_fleet')))), '%outside the meeting hours%');
select test.throws('...and staff cannot override it', format($s$select test.mtg_do('mtg_cs', 'meeting_book', %L)$s$,
  jsonb_build_object('title', 'Fleet sync', 'mode', 'video', 'starts_at', test.mtg_at(0, '10:00'), 'outside_hours', true, 'people', jsonb_build_array(test.id('mtg_fleet')))), '%Only an Admin%');
create temp table mtg_a as select test.mtg_do('mtg_cs', 'meeting_book', jsonb_build_object('title', 'Weekly sync', 'mode', 'video', 'starts_at', test.mtg_at(0, '10:00'),
  'minutes', 30, 'people', jsonb_build_array(test.id('mtg_admin')))) as r;
select test.eq('booked with two people', (select jsonb_array_length(r -> 'people') from mtg_a), 2);
select test.eq('...ends 30 minutes later', (select (r ->> 'ends_at')::timestamptz from mtg_a), test.mtg_at(0, '10:30'));
select test.eq('...the Admin got a bell alert', (select count(*) from app_events where code like 'staff_alert_%' and payload ->> 'rule' = 'meeting_booked'
  and payload ->> 'assigned_to' = test.id('mtg_admin')::text and entity_id = (select (r ->> 'id')::uuid from mtg_a)), 1::bigint);
select test.eq('...each person got a calendar invite (REQUEST)', (select count(*) from calendar_invites where kind = 'meeting' and method = 'REQUEST'
  and uid = 'meeting-' || (select r ->> 'id' from mtg_a) || '@carmacars.ca'), 2::bigint);
select test.eq('...by the staff invite email, with the .ics', (select count(*) from app_events e where e.code = 'staff_calendar_invite' and e.payload ->> '_ics_id' in
  (select id::text from calendar_invites where uid = 'meeting-' || (select r ->> 'id' from mtg_a) || '@carmacars.ca')), 2::bigint);
select test.ok('...the .ics is a Toronto-time REQUEST of that time', (select app.calendar_invite_ics(id) like '%METHOD:REQUEST%DTSTART;TZID=America/Toronto:' || app.ics_local(test.mtg_at(0, '10:00')) || '%'
  from calendar_invites where uid = 'meeting-' || (select r ->> 'id' from mtg_a) || '@carmacars.ca' limit 1));
select test.lives('fleet books cs in fleet''s hours', format($s$select test.mtg_do('mtg_fleet', 'meeting_book', %L)$s$,
  jsonb_build_object('title', 'Car handover plan', 'mode', 'phone', 'starts_at', test.mtg_at(1, '11:00'), 'people', jsonb_build_array(test.id('mtg_cs')))));
select test.throws('a clash is refused even for an Admin outside hours', format($s$select public.door(test.id('mtg_admin'), 'aal2', 'admin_do', 'meeting_book', %L)$s$,
  jsonb_build_object('title', 'Clash', 'mode', 'phone', 'starts_at', test.mtg_at(0, '10:15'), 'outside_hours', true, 'people', jsonb_build_array(test.id('mtg_cs')))), '%already has a meeting%');
select test.ok('the booked time is not offered as free', not exists (select 1 from jsonb_array_elements(test.mtg_read('mtg_admin', 'meeting_slots', jsonb_build_object('people', jsonb_build_array(test.id('mtg_cs')))) -> 'slots') x
  where (x #>> '{}')::timestamptz = test.mtg_at(0, '10:00')));

-- move: an update of the same event
select test.lives('moved to Monday 2 pm', format($s$select test.mtg_do('mtg_admin', 'meeting_move', %L)$s$, jsonb_build_object('id', (select r ->> 'id' from mtg_a), 'starts_at', test.mtg_at(0, '14:00'))));
select test.eq('...each person got the update (SEQUENCE 1)', (select count(*) from calendar_invites where uid = 'meeting-' || (select r ->> 'id' from mtg_a) || '@carmacars.ca' and method = 'REQUEST' and seq = 1
  and starts_at = test.mtg_at(0, '14:00')), 2::bigint);
select test.eq('...and the other person a bell alert', (select count(*) from app_events where code like 'staff_alert_%' and payload ->> 'rule' = 'meeting_booked'
  and payload ->> 'assigned_to' = test.id('mtg_cs')::text and entity_id = (select (r ->> 'id')::uuid from mtg_a)), 1::bigint);
select test.eq('a person in it reads the meeting', (test.mtg_read('mtg_cs', 'meeting', jsonb_build_object('id', (select r ->> 'id' from mtg_a))) ->> 'title'), 'Weekly sync');
select test.throws('...someone not in it does not', format($s$select test.mtg_read('mtg_fleet', 'meeting', %L)$s$, jsonb_build_object('id', (select r ->> 'id' from mtg_a))), '%not found%');
create temp table mtg_late as select test.mtg_do('mtg_admin', 'meeting_book', jsonb_build_object('title', 'Late call', 'mode', 'phone', 'minutes', 30, 'outside_hours', true,
  'starts_local', to_char((test.mtg_at(3, '10:00') at time zone 'America/Toronto')::date, 'YYYY-MM-DD') || 'T20:30', 'people', jsonb_build_array(test.id('mtg_fleet')))) as r;
select test.eq('an Admin books outside hours by Toronto clock time', (select to_char(starts_at at time zone 'America/Toronto', 'HH24:MI') from meetings
  where id = (select (r ->> 'id')::uuid from mtg_late)), '20:30');
select test.throws('someone not in it cannot move it', format($s$select test.mtg_do('mtg_fleet', 'meeting_move', %L)$s$, jsonb_build_object('id', (select r ->> 'id' from mtg_a), 'starts_at', test.mtg_at(0, '15:00'))), '%not found%');

-- the call
select test.throws('the call does not open a day early', format($s$select public.door(test.id('mtg_cs'), 'aal2', 'ops_read', 'call_join', %L)$s$,
  jsonb_build_object('room', 'meeting', 'meeting_id', (select r ->> 'id' from mtg_a))), '%opens 15 minutes before%');
update meetings set starts_at = now() + interval '5 minutes', ends_at = now() + interval '35 minutes' where id = (select (r ->> 'id')::uuid from mtg_a);
-- booked days ago, not a last-minute change (a meeting changed within the hour gets no reminder)
update meetings set timed_at = now() - interval '2 days' where id = (select (r ->> 'id')::uuid from mtg_a);
select test.eq('in the window, a person in it joins room mt-<id>', (public.door(test.id('mtg_cs'), 'aal2', 'ops_read', 'call_join', jsonb_build_object('room', 'meeting', 'meeting_id', (select r ->> 'id' from mtg_a))) ->> 'room'),
  'mt-' || (select r ->> 'id' from mtg_a));
select test.throws('...someone not in it cannot', format($s$select public.door(test.id('mtg_fleet'), 'aal2', 'ops_read', 'call_join', %L)$s$,
  jsonb_build_object('room', 'meeting', 'meeting_id', (select r ->> 'id' from mtg_a))), '%not found%');
select test.eq('...joining is recorded', (app.call_event(jsonb_build_object('room', 'mt-' || (select r ->> 'id' from mtg_a), 'identity', 'u-' || test.id('mtg_cs'), 'event', 'joined')) ->> 'ok'), 'true');
select test.ok('reminders run', app.meeting_reminders(now()) >= 1);
select test.eq('...one bell alert each in the hour before', (select count(*) from app_events where payload ->> 'rule' = 'meeting_soon' and entity_id = (select (r ->> 'id')::uuid from mtg_a)), 2::bigint);
select test.lives('...run again', 'select app.meeting_reminders(now())');
select test.eq('...and only once', (select count(*) from app_events where payload ->> 'rule' = 'meeting_soon' and entity_id = (select (r ->> 'id')::uuid from mtg_a)), 2::bigint);

-- cancel: the CANCEL
select test.lives('cancelled', format($s$select test.mtg_do('mtg_cs', 'meeting_cancel', %L)$s$, jsonb_build_object('id', (select r ->> 'id' from mtg_a), 'reason', 'Moved to the townhall')));
select test.eq('...each person got the CANCEL', (select count(*) from calendar_invites where uid = 'meeting-' || (select r ->> 'id' from mtg_a) || '@carmacars.ca' and method = 'CANCEL'), 2::bigint);
select test.throws('...it cannot be moved again', format($s$select test.mtg_do('mtg_cs', 'meeting_move', %L)$s$, jsonb_build_object('id', (select r ->> 'id' from mtg_a), 'starts_at', test.mtg_at(1, '10:00'))), '%cancelled%');

-- an owner lead booked by staff
create temp table mtg_l as select public.door(test.id('mtg_admin'), 'aal2', 'admin_do', 'meeting_book', jsonb_build_object('mode', 'phone', 'starts_at', test.mtg_at(2, '11:00'),
  'lead', test.id('mtg_lead'))) as r;
select test.eq('the lead meeting is titled for the lead', (select r ->> 'title' from mtg_l), 'Call with Dana Example');
select test.eq('...the lead got a booked email with the .ics', (select count(*) from notification_outbox o where o.code = 'owner_lead_meeting_booked' and o.to_address = 'dana.mt@example.test'
  and o.payload ->> '_ics_id' is not null and o.payload ->> 'is_video' = 'false'), 1::bigint);
select test.ok('...the .ics names no staff address: the organizer is hello@', (select app.outbox_inline_files(o.id) -> 0 ->> 'content' like '%ORGANIZER;CN=CarmaCars:mailto:hello@carmacars.ca%'
  and app.outbox_inline_files(o.id) -> 0 ->> 'content' not like '%mtg_admin@%' and app.outbox_inline_files(o.id) -> 0 ->> 'filename' = 'carmacars-meeting.ics'
  from notification_outbox o where o.code = 'owner_lead_meeting_booked' and o.to_address = 'dana.mt@example.test'));
select test.ok('...the email names no staff email or phone', (select o.payload::text not like '%@example.test%' and o.payload::text not like '%+1%' from notification_outbox o
  where o.code = 'owner_lead_meeting_booked' and o.to_address = 'dana.mt@example.test'));
select test.eq('...the lead page''s owner step shows it', (select payload #>> '{owner_steps,meeting,meeting_id}' from leads where id = test.id('mtg_lead')), (select r ->> 'id' from mtg_l));
select test.ok('...and a booking page link was made for the lead', exists (select 1 from meeting_lead_links where lead_id = test.id('mtg_lead') and revoked_at is null));

-- the lead's own page
create temp table mtg_k as select token from meeting_lead_links where lead_id = test.id('mtg_lead') and revoked_at is null;
select test.eq('the page opens with the booked call', (public.server_meeting_link_peek((select token from mtg_k)) #>> '{meeting,starts_at}')::timestamptz, test.mtg_at(2, '11:00'));
select test.ok('...and shows no staff email or phone', public.server_meeting_link_peek((select token from mtg_k))::text !~ '(@example\.test|\+1416)');
select test.eq('a bad token is not found', (public.server_meeting_link_peek(repeat('0', 64)) ->> 'state'), 'not_found');
select test.eq('a time that is not free is refused', (public.server_meeting_link_book((select token from mtg_k), jsonb_build_object('starts_at', test.mtg_at(5, '11:00'), 'mode', 'video')) ->> 'error'), 'taken');
select test.eq('the lead moves it to video at 1 pm', (public.server_meeting_link_book((select token from mtg_k), jsonb_build_object('starts_at', test.mtg_at(2, '13:00'), 'mode', 'video')) ->> 'ok'), 'true');
select test.eq('...the same meeting moved (no second one)', (select count(*) from meetings where lead_id = test.id('mtg_lead') and status = 'booked'), 1::bigint);
select test.eq('...the lead got the update (SEQUENCE 1, video)', (select count(*) from calendar_invites where kind = 'meeting_lead' and method = 'REQUEST' and seq = 1
  and meeting_id = (select (r ->> 'id')::uuid from mtg_l) and location like '%/meet/%'), 1::bigint);
select test.eq('...and the Admin a bell alert', (select count(*) from app_events where payload ->> 'rule' = 'meeting_booked' and payload ->> 'assigned_to' = test.id('mtg_admin')::text
  and payload ->> 'alert_title' like '%moved your call%'), 1::bigint);
select test.eq('...the staff invite moved too', (select starts_at from calendar_invites where kind = 'meeting' and user_id = test.id('mtg_admin')
  and uid = 'meeting-' || (select r ->> 'id' from mtg_l) || '@carmacars.ca' order by created_at desc, seq desc limit 1), test.mtg_at(2, '13:00'));
-- the guest join
select test.eq('join is closed until 15 minutes before', (public.server_meeting_guest_open((select token from mtg_k), 'nonce-aaaaaaaaaaaaaaaaaaaaaa') ->> 'error'), 'early');
update meetings set starts_at = now() + interval '5 minutes', ends_at = now() + interval '35 minutes' where id = (select (r ->> 'id')::uuid from mtg_l);
-- booked days ago, not a last-minute change (a meeting changed within the hour gets no reminder)
update meetings set timed_at = now() - interval '2 days' where id = (select (r ->> 'id')::uuid from mtg_l);
select test.eq('in the window the first browser joins', (public.server_meeting_guest_open((select token from mtg_k), 'nonce-aaaaaaaaaaaaaaaaaaaaaa') ->> 'ok'), 'true');
select test.eq('...another browser is refused', (public.server_meeting_guest_open((select token from mtg_k), 'nonce-bbbbbbbbbbbbbbbbbbbbbb') ->> 'error'), 'used');
select test.eq('...the session gives the guest identity g-<meeting>', (public.server_meeting_guest_session((select (r ->> 'id')::uuid from mtg_l), 'nonce-aaaaaaaaaaaaaaaaaaaaaa') ->> 'identity'),
  'g-' || (select r ->> 'id' from mtg_l));
select test.eq('...the guest is counted in the call', (app.call_event(jsonb_build_object('room', 'mt-' || (select r ->> 'id' from mtg_l), 'identity', 'g-' || (select r ->> 'id' from mtg_l), 'event', 'joined')) ->> 'ok'), 'true');
select test.eq('...by the lead''s name, as a guest', (select name || '/' || role from call_participants where identity = 'g-' || (select r ->> 'id' from mtg_l)), 'Dana Example/guest');
select test.eq('...another meeting''s guest is not let in', (app.call_event(jsonb_build_object('room', 'mt-' || (select r ->> 'id' from mtg_l), 'identity', 'g-' || (select r ->> 'id' from mtg_a), 'event', 'joined')) ->> 'error'), 'not_this_room');
select test.ok('reminders run for the lead', app.meeting_reminders(now()) >= 1);
select test.eq('...the lead gets the hour-before reminder', (select count(*) from notification_outbox where code = 'owner_lead_meeting_reminder' and to_address = 'dana.mt@example.test'), 1::bigint);
-- the lead cancels
select test.eq('the lead cancels', (public.server_meeting_link_cancel((select token from mtg_k), 'Sold the car') ->> 'ok'), 'true');
select test.eq('...the lead got the CANCEL', (select count(*) from notification_outbox where code = 'owner_lead_meeting_cancelled' and to_address = 'dana.mt@example.test' and payload ->> '_ics_id' is not null), 1::bigint);
select test.eq('...the staff side too', (select method from calendar_invites where kind = 'meeting' and user_id = test.id('mtg_admin') and uid = 'meeting-' || (select r ->> 'id' from mtg_l) || '@carmacars.ca'
  order by created_at desc, seq desc limit 1), 'CANCEL');

-- the booking page by email
select test.throws('a staff member who does not see the lead cannot send the page', format($s$select test.mtg_do('mtg_fleet', 'meeting_lead_link', %L)$s$, jsonb_build_object('lead', test.id('mtg_lead'))), '%');
create temp table mtg_s as select public.door(test.id('mtg_admin'), 'aal2', 'admin_do', 'meeting_lead_link', jsonb_build_object('lead', test.id('mtg_lead'))) as r;
select test.ok('the page link is sent by email', (select r ->> 'url' like '%/meet/%' from mtg_s) and exists (select 1 from notification_outbox where code = 'owner_lead_meeting_link' and to_address = 'dana.mt@example.test'
  and payload ->> 'booking_url' = (select r ->> 'url' from mtg_s)));
select test.eq('...the old link is replaced', (public.server_meeting_link_peek((select token from mtg_k)) ->> 'state'), 'replaced');

-- the browser roles reach none of it
select test.ok('no browser role can run the meeting functions', not exists (select 1 from pg_proc p where p.proname ~ '^(server_)?meeting' and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))));

update notification_catalogue c set template_html = m.template_html, template_text = m.template_text from mtg_cat m where m.code = c.code;
