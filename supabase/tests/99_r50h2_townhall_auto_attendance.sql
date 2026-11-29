-- 99: r50 hotfix 2 (5263, REQ-156): townhall attendance from the in-site call by itself. In the call for the set share
-- (Program settings townhall_attend_share_bps, 50%) counts as attended; less does not; a call event clears an absence
-- only at the share; the Admin's list fills itself with each person's minutes; Correct is an override, logged; without
-- an in-site call the outside-link rules stay. Fixtures "th56"; addresses are example.test.
select test.suite('99 r50h2 townhall attendance from the call (5263)');
select test.mk_user('th56_admin', 'admin');
select test.mk_user('th56_cs1', 'va', 'cs');
select test.mk_user('th56_cs2', 'va', 'cs');
select test.mk_user('th56_field', 'field');

-- the townhall started 20 minutes ago, 30 minutes long, in the site
update program_settings set townhall_weekday = extract(isodow from now() at time zone 'America/Toronto')::int,
       townhall_time = to_char((now() - interval '20 minutes') at time zone 'America/Toronto', 'HH24:MI'), townhall_minutes = 30, calls_mode = 'in_site', townhall_attend_share_bps = 5000
 where id = (app.settings()).id;
-- the Admin list takes the latest townhall call that ran: a call another file ran minutes ago (99_r50_in_site_calls starts
-- one 5 minutes before its own now) is later than this one and would be read instead (REQ-117, run 46211755281)
delete from call_rooms where kind = 'townhall';
create temp table th56_j as select app.door(test.id('th56_admin'), 'aal2', 'admin_read', 'call_join', '{"room":"townhall"}') j;
create temp table th56_m as select app.townhall_next(now()) m;
create function pg_temp.ev(p_user text, p_event text, p_ago interval) returns jsonb language sql as
$$ select public.server_call_event(jsonb_build_object('room', (select j ->> 'room' from th56_j), 'identity', 'u-' || test.id(p_user), 'event', p_event, 'at', now() - p_ago)) $$;
select test.eq('the share is a Program setting, 50% by default', (select column_default from information_schema.columns where table_name = 'program_settings' and column_name = 'townhall_attend_share_bps'), '5000');

select pg_temp.ev('th56_admin', 'joined', interval '20 minutes');
select pg_temp.ev('th56_cs1', 'joined', interval '20 minutes');
select pg_temp.ev('th56_cs2', 'joined', interval '5 minutes');
select pg_temp.ev('th56_cs1', 'left', interval '2 minutes');
select pg_temp.ev('th56_cs2', 'left', interval '1 minute');
select pg_temp.ev('th56_admin', 'seen', interval '0 minutes');

select test.eq('the call ran 20 minutes so far (first join to last seen)', (select app.townhall_call_length(m) from th56_m), 1200);
select test.eq('18 minutes of 20: attended', (select app.townhall_call_seconds(m, test.id('th56_cs1'))::text || ' ' || app.townhall_attended(m, test.id('th56_cs1'))::text from th56_m), '1080 true');
select test.eq('4 minutes of 20: not attended, although they joined', (select app.townhall_call_seconds(m, test.id('th56_cs2'))::text || ' ' || app.townhall_attended(m, test.id('th56_cs2'))::text from th56_m), '240 false');
select test.ok('never joined: not attended', (select not app.townhall_attended(m, test.id('th56_field')) from th56_m));
update program_settings set townhall_attend_share_bps = 9500 where id = (app.settings()).id;
select test.ok('the share follows the setting (95%: 18 of 20 minutes is not enough)', (select not app.townhall_attended(m, test.id('th56_cs1')) from th56_m));
update program_settings set townhall_attend_share_bps = 5000 where id = (app.settings()).id;

-- the meeting closed with both absent: a call event clears only the one who reached the share
insert into townhall_meetings (meeting_at, absent) select m, array[test.id('th56_cs1'), test.id('th56_cs2'), test.id('th56_field')] from th56_m;
select pg_temp.ev('th56_cs2', 'seen', interval '0 minutes');
select pg_temp.ev('th56_cs1', 'seen', interval '0 minutes');
select test.eq('only the one in the call for its share is cleared', (select array_to_string(array(select x from unnest(absent) x order by x), ',') from townhall_meetings where meeting_at = (select m from th56_m)),
  array_to_string(array(select x from unnest(array[test.id('th56_cs2'), test.id('th56_field')]) x order by x), ','));

-- the Admin's list fills itself; staff see the share, not the list
create temp table th56_v as select app.door(test.id('th56_admin'), 'aal2', 'ops_read', 'townhall', '{}'::jsonb) v;
select test.ok('the Admin list is from the call', (select (v #>> '{mark,from_call}')::boolean and (v #>> '{mark,share_bps}')::int = 5000 from th56_v));
select test.eq('each person with their minutes and the result', (select x ->> 'minutes' || ' ' || (x ->> 'present') from th56_v, jsonb_array_elements(v #> '{mark,people}') x where x ->> 'user_id' = test.id('th56_cs1')::text), '18 true');
select test.eq('the one below the share shows as not there', (select x ->> 'minutes' || ' ' || (x ->> 'present') from th56_v, jsonb_array_elements(v #> '{mark,people}') x where x ->> 'user_id' = test.id('th56_cs2')::text), '4 false');
select test.ok('staff see the share and no list', (select v ? 'attend_share_bps' and not (v ? 'mark' and v -> 'mark' <> 'null'::jsonb) from (select app.door(test.id('th56_cs1'), 'aal2', 'ops_read', 'townhall', '{}'::jsonb) v) x));

-- Correct: an override for a mistake, logged; the call does not undo it
select app.door(test.id('th56_admin'), 'aal2', 'ops_do', 'townhall_mark', jsonb_build_object('user_id', test.id('th56_cs2'), 'present', true, 'meeting_at', m)) from th56_m;
select app.door(test.id('th56_admin'), 'aal2', 'ops_do', 'townhall_mark', jsonb_build_object('user_id', test.id('th56_cs1'), 'present', false, 'meeting_at', m)) from th56_m;
select pg_temp.ev('th56_cs1', 'seen', interval '0 minutes');
select test.eq('the corrections stand', (select app.townhall_attended(m, test.id('th56_cs2'))::text || ' ' || app.townhall_attended(m, test.id('th56_cs1'))::text from th56_m), 'true false');
select test.ok('and are logged as corrections', (select count(*) = 2 from audit_log where action = 'townhall_mark' and after ->> 'correction' = 'true' and entity_id in (test.id('th56_cs1')::text, test.id('th56_cs2')::text)));
select test.ok('the list marks them corrected', (select bool_and((x ->> 'corrected')::boolean) from jsonb_array_elements(app.door(test.id('th56_admin'), 'aal2', 'ops_read', 'townhall', '{}'::jsonb) #> '{mark,people}') x
  where x ->> 'user_id' in (test.id('th56_cs1')::text, test.id('th56_cs2')::text)));
select test.throws('staff cannot correct', $$select app.door(test.id('th56_cs1'), 'aal2', 'ops_do', 'townhall_mark', jsonb_build_object('user_id', test.id('th56_cs1'), 'present', true))$$);

-- a meeting on the outside link (no in-site call): a check-in counts, an unconfirmed join does not (1505)
insert into townhall_attendance (meeting_at, user_id, method, confirmed_at) values (timestamptz '2026-01-05 19:00+00', test.id('th56_cs1'), 'checkin', now()), (timestamptz '2026-01-05 19:00+00', test.id('th56_cs2'), 'join', null);
select test.eq('outside link: the 1505 rules', app.townhall_attended(timestamptz '2026-01-05 19:00+00', test.id('th56_cs1'))::text || ' ' || app.townhall_attended(timestamptz '2026-01-05 19:00+00', test.id('th56_cs2'))::text, 'true false');
