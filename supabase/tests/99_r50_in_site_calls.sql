-- 99: calls in the site (migration 5010, docs/changes/2026-11-24-r50-in-site-calls.md): who may join the townhall call,
-- the attendance recorded by itself from joins and leaves (missed counts keep working), Admin's live list, the interview
-- room per slot and the candidate's single-use link, the fallback switch. Fixtures "cl50".
select test.suite('99 r50 in-site calls: townhall join and attendance, live list, interview rooms, single-use guest link, fallback');
select test.mk_user('cl50_admin', 'admin');
select test.mk_user('cl50_cs', 'va', 'cs');
select test.mk_user('cl50_field', 'field');
create function test.cl50(p_user text, p_call text, p_name text, p jsonb) returns jsonb language sql as $$ select app.door(test.id(p_user), 'aal2', p_call, p_name, p) $$;

-- ================================================================ 1. joining the townhall
-- the townhall is now: today, starting 5 minutes ago (Toronto), or at midnight in the first 5 minutes of a day
update program_settings set townhall_weekday = extract(isodow from now() at time zone 'America/Toronto')::int,
       townhall_time = to_char(greatest((now() - interval '5 minutes') at time zone 'America/Toronto', date_trunc('day', now() at time zone 'America/Toronto')), 'HH24:MI'), townhall_minutes = 45, calls_mode = 'in_site'
 where id = (app.settings()).id;
create temp table cl50_j as select test.cl50('cl50_cs', 'ops_read', 'call_join', '{"room":"townhall"}') j;
select test.ok('a staff member may join the townhall call', (select j ->> 'room' from cl50_j) like 'townhall-%');
select test.eq('as a member, with their own identity', (select j ->> 'role' || ' ' || (j ->> 'identity') from cl50_j), 'member u-' || test.id('cl50_cs'));
select test.eq('the Admin presents', test.cl50('cl50_admin', 'admin_read', 'call_join', '{"room":"townhall"}') ->> 'role', 'presenter');
select test.ok('the townhall reads say the call is in the site', (test.cl50('cl50_cs', 'ops_read', 'townhall_link', '{}') ->> 'in_site')::boolean);
select test.throws('a renter may not join', $$select app.call_join(test.mk_renter('cl50_renter'), '{"room":"townhall"}')$$, '%Staff only%');

-- ================================================================ 2. attendance by itself
select public.server_call_event(jsonb_build_object('room', (select j ->> 'room' from cl50_j), 'identity', 'u-' || test.id('cl50_cs'), 'event', 'joined', 'at', now() - interval '4 minutes'));
-- 5263 (REQ-156): joining records the attendance row; it counts once they were in the call for its share (99_r50h2_townhall_auto_attendance)
select test.ok('joining records the attendance, confirmed', exists (select 1 from townhall_attendance where meeting_at = app.townhall_next(now()) and user_id = test.id('cl50_cs') and confirmed_at is not null));
select test.eq('method call, with the join time', (select method || ' ' || (joined_at is not null)::text from townhall_attendance where user_id = test.id('cl50_cs') and meeting_at = app.townhall_next(now())), 'call true');
select test.eq('the Admin sees them in the call', (select jsonb_array_length(test.cl50('cl50_admin', 'admin_read', 'call_live', '{"room":"townhall"}') -> 'in')), 1);
select test.ok('and who has not joined', test.cl50('cl50_admin', 'admin_read', 'call_live', '{"room":"townhall"}') -> 'not_joined' @> jsonb_build_array(jsonb_build_object('user_id', test.id('cl50_field'))));
select public.server_call_event(jsonb_build_object('room', (select j ->> 'room' from cl50_j), 'identity', 'u-' || test.id('cl50_cs'), 'event', 'left', 'at', now() - interval '1 minute'));
select test.eq('leaving records the leave time and the minutes', (select (left_at is not null)::text || ' ' || seconds from townhall_attendance where user_id = test.id('cl50_cs') and meeting_at = app.townhall_next(now())), 'true 180');
select public.server_call_event(jsonb_build_object('room', (select j ->> 'room' from cl50_j), 'identity', 'u-' || test.id('cl50_cs'), 'event', 'joined'));
select test.eq('back in: a second visit, still in', (select joins::text || ' ' || (left_at is null)::text from call_participants where identity = 'u-' || test.id('cl50_cs')), '2 true');
select test.throws('an unknown identity is refused', $$select public.server_call_event('{"room":"x","identity":"robert","event":"joined"}')$$, '%Unknown participant%');
select test.throws('a staff member cannot read the live list', $$select test.cl50('cl50_cs', 'admin_read', 'call_live', '{"room":"townhall"}')$$);

-- the meeting is closed with the absences: the one in the call is not absent, the one who never joined is
insert into townhall_meetings (meeting_at, absent) values (app.townhall_next(now()), array[test.id('cl50_field'), test.id('cl50_cs')]);
select public.server_call_event(jsonb_build_object('room', (select j ->> 'room' from cl50_j), 'identity', 'u-' || test.id('cl50_cs'), 'event', 'seen'));
select test.ok('a closed meeting is corrected for someone in the call', not exists (select 1 from townhall_meetings where meeting_at = app.townhall_next(now()) and test.id('cl50_cs') = any (absent)));
select test.ok('the missed count still counts who never joined', exists (select 1 from townhall_meetings where meeting_at = app.townhall_next(now()) and test.id('cl50_field') = any (absent)));

-- ================================================================ 3. too early, cancelled
update program_settings set townhall_time = to_char((now() + interval '3 hours') at time zone 'America/Toronto', 'HH24:MI') where id = (app.settings()).id;
select test.throws('staff cannot join hours before', $$select test.cl50('cl50_cs', 'ops_read', 'call_join', '{"room":"townhall"}')$$, '%opens 15 minutes before%');
select test.ok('the Admin can open it early to set up', test.cl50('cl50_admin', 'admin_read', 'call_join', '{"room":"townhall"}') ->> 'room' like 'townhall-%');

-- ================================================================ 4. the fallback
select test.throws('the outside link cannot be the fallback while it is empty', $$select test.cl50('cl50_admin', 'admin_do', 'calls_mode', '{"mode":"link"}')$$, '%outside call link%');
update program_settings set townhall_call_url = 'https://meet.example.test/carmacars' where id = (app.settings()).id;
select test.eq('the Admin switches to the outside link', test.cl50('cl50_admin', 'admin_do', 'calls_mode', '{"mode":"link"}') ->> 'calls_mode', 'link');
select test.ok('the townhall reads say so', not (test.cl50('cl50_cs', 'ops_read', 'townhall', '{}') ->> 'in_site')::boolean);
select test.throws('staff cannot switch it', $$select test.cl50('cl50_cs', 'admin_do', 'calls_mode', '{"mode":"in_site"}')$$);
select test.eq('and back to the site', test.cl50('cl50_admin', 'admin_do', 'calls_mode', '{"mode":"in_site"}') ->> 'calls_mode', 'in_site');

-- ================================================================ 5. interview calls: a room per slot, the single-use link
insert into interview_days (day, start_time, end_time, mode, note) values (app.local_date(now()), '00:00', '23:59', 'video', 'cl50 day');
insert into interview_slots (day_id, starts_at, ends_at) select d.id, now() + interval '31 minutes', now() + interval '46 minutes' from interview_days d where d.note = 'cl50 day';
insert into job_applications (role_id, status, full_name, email, phone) select id, 'invited', 'Cl Fifty', 'cand@cl50.example.test', '+14165550122' from hiring_roles where slug = 'va-fleet-operations';
create function test.cl50_app() returns job_applications language sql stable as $$ select * from job_applications where email = 'cand@cl50.example.test' $$;
select app.hiring_book((test.cl50_app()).token, (select s.id from interview_slots s join interview_days d on d.id = s.day_id where d.note = 'cl50 day'));
select test.ok('the booked call''s link is in the site, not Jitsi', (test.cl50_app()).meet_url like 'https://carmacars.ca/call/i/%');
select test.eq('only its hash is kept', (select count(*) from call_guest_links where application_id = (test.cl50_app()).id and revoked_at is null and token_hash = app.call_token_hash(substr((test.cl50_app()).meet_url, length('https://carmacars.ca/call/i/') + 1))), 1::bigint);
select test.ok('no Google Meet sync for it', (test.cl50_app()).meet_sync is null);
create temp table cl50_t as select substr((test.cl50_app()).meet_url, length('https://carmacars.ca/call/i/') + 1) t;
-- 31 minutes ahead: too early to open (and a look does not use it)
select test.eq('too early: the page says when it opens', public.server_call_guest_peek((select t from cl50_t)) ->> 'state', 'early');
select test.eq('too early: not used', public.server_call_guest_open((select t from cl50_t), 'nonce-aaaaaaaaaaaaaaaaaaaa') ->> 'error', 'early');
update interview_slots set starts_at = now() + interval '5 minutes', ends_at = now() + interval '20 minutes' where id = (test.cl50_app()).slot_id;
select test.ok('a look (an email scanner) does not use the link', not (public.server_call_guest_peek((select t from cl50_t)) ->> 'used')::boolean);
create temp table cl50_o as select public.server_call_guest_open((select t from cl50_t), 'nonce-aaaaaaaaaaaaaaaaaaaa') o;
select test.ok('the first open from a browser works', ((select o from cl50_o) ->> 'ok')::boolean);
select test.ok('the same browser may open it again', (public.server_call_guest_open((select t from cl50_t), 'nonce-aaaaaaaaaaaaaaaaaaaa') ->> 'ok')::boolean);
select test.eq('another browser is refused: single use', public.server_call_guest_open((select t from cl50_t), 'nonce-bbbbbbbbbbbbbbbbbbbb') ->> 'error', 'used');
select test.eq('a made-up token is not found', public.server_call_guest_open('nope', 'nonce-bbbbbbbbbbbbbbbbbbbb') ->> 'error', 'not_found');
create temp table cl50_s as select public.server_call_guest_session(((select o from cl50_o) ->> 'link_id')::uuid, 'nonce-aaaaaaaaaaaaaaaaaaaa') s;
select test.eq('the session gives the slot''s private room', (select s ->> 'room' from cl50_s), 'iv-' || (test.cl50_app()).slot_id);
select test.eq('as a guest without a staff account', (select s ->> 'identity' || ' ' || (s ->> 'role') from cl50_s), 'g-' || (test.cl50_app()).id || ' guest');
select test.eq('a forged session nonce is refused', public.server_call_guest_session(((select o from cl50_o) ->> 'link_id')::uuid, 'nonce-cccccccccccccccccccc') ->> 'error', 'used');
select test.eq('the interviewer joins the same room', test.cl50('cl50_admin', 'admin_read', 'call_join', jsonb_build_object('room', 'interview', 'application_id', (test.cl50_app()).id)) ->> 'room', 'iv-' || (test.cl50_app()).slot_id);
select test.throws('staff cannot join an interview', format($$select test.cl50('cl50_cs', 'ops_read', 'call_join', '{"room":"interview","application_id":"%s"}')$$, (test.cl50_app()).id), '%Only an Admin%');
select public.server_call_event(jsonb_build_object('room', 'iv-' || (test.cl50_app()).slot_id, 'identity', 'g-' || (test.cl50_app()).id, 'event', 'joined'));
select test.eq('the candidate shows in the room', (select role from call_participants c join call_rooms r on r.id = c.room_id where r.name = 'iv-' || (test.cl50_app()).slot_id and c.identity = 'g-' || (test.cl50_app()).id), 'guest');
select test.eq('another candidate''s identity is refused in this room', public.server_call_event(jsonb_build_object('room', 'iv-' || (test.cl50_app()).slot_id, 'identity', 'g-' || gen_random_uuid(), 'event', 'joined')) ->> 'error', 'not_this_room');
-- cancelled: the link stops working
select app.hiring_cancel((test.cl50_app()).token);
select test.eq('a cancelled call''s link no longer opens', public.server_call_guest_open((select t from cl50_t), 'nonce-aaaaaaaaaaaaaaaaaaaa') ->> 'error', 'replaced');

-- 6401 (REQ-867): three held townhalls missed in a row lock an account, two do not
insert into townhall_meetings (meeting_at, absent) values (now() + interval '1000 days', '{}'), (now() + interval '1007 days', array[test.id('cl50_field')]), (now() + interval '1014 days', array[test.id('cl50_field')]);
select app.townhall_lockouts(now());
select test.ok('3 townhalls: two missed in a row do not lock', (select inactive_locked_at is null from staff_profiles where user_id = test.id('cl50_field')));
insert into townhall_meetings (meeting_at, absent) values (now() + interval '1021 days', array[test.id('cl50_field')]);
select app.townhall_lockouts(now());
select test.ok('3 townhalls: three missed in a row lock', (select inactive_locked_at is not null and lock_reason = 'townhall' from staff_profiles where user_id = test.id('cl50_field')));

-- 7260 (REQ-1204): an unlock resets the count: one more miss after it does not lock again; three after it do
update staff_profiles set inactive_locked_at = null, inactive_unlocked_at = now() + interval '1022 days' where user_id = test.id('cl50_field');
insert into townhall_meetings (meeting_at, absent) values (now() + interval '1028 days', array[test.id('cl50_field')]);
select app.townhall_lockouts(now());
select test.ok('after an unlock, one more miss does not lock again', (select inactive_locked_at is null from staff_profiles where user_id = test.id('cl50_field')));
insert into townhall_meetings (meeting_at, absent) values (now() + interval '1035 days', array[test.id('cl50_field')]), (now() + interval '1042 days', array[test.id('cl50_field')]);
select app.townhall_lockouts(now());
select test.ok('three misses after the unlock lock again', (select inactive_locked_at is not null from staff_profiles where user_id = test.id('cl50_field')));

-- 7260 (REQ-1204): a townhall with attendance rows but nobody counted as attended (0 of the minimum 4) does not count
select test.mk_user('cl50_s1', 'va', 'cs'), test.mk_user('cl50_s2', 'va', 'cs'), test.mk_user('cl50_s3', 'va', 'cs');   -- the team has at least the minimum (5676)
update program_settings set townhall_weekday = extract(isodow from app.today() - 1)::int, townhall_time = '10:00', townhall_minutes = 45, townhall_min_attendees = 4
 where id = (app.settings()).id;
insert into townhall_attendance (meeting_at, user_id, method) values ((((app.today() - 1) + time '10:00') at time zone 'America/Toronto'), test.id('cl50_cs'), 'join');
select app.job_townhall(now());
select test.ok('0 attended with a join row: recorded as not held, nobody absent',
  (select not_held and absent = '{}' and not_held_reason like 'Fewer than 4 attended (0)%' from townhall_meetings where meeting_at = (((app.today() - 1) + time '10:00') at time zone 'America/Toronto')));
