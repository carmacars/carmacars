-- 99: REQ-1204 (7240): a townhall counts only with the minimum in it; a lockout it caused is lifted. Fixtures start with "tm7".
select test.suite('99 REQ-1204 townhall minimum');
select test.mk_user('tm7_a', 'admin');
select test.mk_user('tm7_p1', 'va', 'sales');
select test.mk_user('tm7_p2', 'va', 'sales');
select test.mk_user('tm7_p3', 'va', 'sales');
select test.mk_user('tm7_p4', 'va', 'sales');
select test.mk_user('tm7_p5', 'va', 'sales');
select test.mk_user('tm7_p6', 'va', 'sales');
select test.mk_user('tm7_p7', 'va', 'sales');
select test.mk_user('tm7_p8', 'va', 'sales');
select test.mk_user('tm7_p9', 'va', 'sales');
select test.mk_user('tm7_p10', 'va', 'sales');
select test.mk_user('tm7_p11', 'va', 'sales');
select test.mk_user('tm7_lk', 'va', 'sales');

select test.eq('the column default is 10 (7240)', (select column_default from information_schema.columns where table_name = 'program_settings' and column_name = 'townhall_min_attendees'), '10');
update program_settings set townhall_min_attendees = 10 where id = (app.settings()).id;

-- a meeting 3 days ago, recorded as held: 5 attended, tm7_lk was absent and is locked for it
insert into townhall_meetings (meeting_at, absent) values (now() - interval '3 days', array[test.id('tm7_lk')]);
insert into townhall_attendance (meeting_at, user_id, method, confirmed_at)
select (select max(meeting_at) from townhall_meetings), test.id('tm7_p' || g), 'checkin', now() from generate_series(1, 5) g;
update staff_profiles set inactive_locked_at = now(), lock_reason = 'townhall' where user_id = test.id('tm7_lk');
insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
select null, 'staff_locked_townhall', 'staff_profiles', test.id('tm7_lk')::text, jsonb_build_object('meetings', jsonb_build_array((select max(meeting_at) from townhall_meetings)));

select test.eq('5 of the minimum 10: judged again as not held', app.townhall_rejudge(now()), 1);
select test.ok('the meeting is not held and nobody is absent', exists (select 1 from townhall_meetings where not_held and absent = '{}' and not_held_reason like 'Fewer than 10%'));
select test.ok('the lockout it caused is lifted', (select inactive_locked_at is null from staff_profiles where user_id = test.id('tm7_lk')));
select test.eq('a second run changes nothing', app.townhall_rejudge(now()), 0);
