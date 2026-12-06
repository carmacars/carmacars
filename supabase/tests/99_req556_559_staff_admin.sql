-- 99: migration 5670 (REQ-556, REQ-559): End access keeps its reason and Admin sees it; a townhall with fewer staff than
-- the minimum is recorded as not held. Fixtures "sa5"; example.test only.
select test.suite('99 req556 req559 staff admin (5670)');

select test.mk_user('sa5_admin', 'admin');
select test.mk_user('sa5_cs', 'va', 'cs');
select test.mk_user('sa5_fleet', 'va', 'fleet');
select test.mk_user('sa5_fin', 'va', 'finance');
create function test.sa5(p_user text, p_call text, p_name text, p jsonb default '{}') returns jsonb language sql as $$ select app.door(test.id(p_user), 'aal2', p_call, p_name, p) $$;

-- REQ-556: the reason of an ended account
select test.sa5('sa5_admin', 'admin_do', 'staff_end', jsonb_build_object('user', test.id('sa5_fin'), 'reason', 'Stopped answering for two weeks'));
select test.eq('Admin sees why the access ended', test.sa5('sa5_admin', 'admin_read', 'staff_access_facts') -> test.id('sa5_fin')::text ->> 'end_reason', 'Stopped answering for two weeks');
select test.eq('an active account has no end reason', test.sa5('sa5_admin', 'admin_read', 'staff_access_facts') -> test.id('sa5_cs')::text ->> 'end_reason', null);
update staff_profiles set is_active = true where user_id = test.id('sa5_fin');
select test.eq('restoring clears the reason', (select end_reason from staff_profiles where user_id = test.id('sa5_fin')), null);
select test.sa5('sa5_admin', 'admin_do', 'staff_end', jsonb_build_object('user', test.id('sa5_fin')));
select test.eq('ending without a reason leaves none', (select end_reason from staff_profiles where user_id = test.id('sa5_fin')), null);

-- REQ-559: the minimum
delete from townhall_meetings;
delete from townhall_attendance;
delete from townhall_cancellations;
update program_settings set townhall_weekday = extract(isodow from app.today() - 2)::int, townhall_time = '10:00';
select test.eq('the default minimum is 4', (select townhall_min_attendees from program_settings where id = (app.settings()).id), 4);
create temp table sa5_m as select app.townhall_next(now() - interval '3 days') m;
grant select on sa5_m to public;
-- 1 attended of 3 active staff: under the minimum
insert into townhall_attendance (meeting_at, user_id, method) select m, test.id('sa5_cs'), 'checkin' from sa5_m;
select app.job_townhall(now());
select test.eq('3 or fewer attended: not held, nobody absent', (select not_held || '|' || cardinality(absent) from townhall_meetings, sa5_m where meeting_at = m), 'true|0');
select test.ok('the reason says why', (select not_held_reason like 'Fewer than 4 attended%' from townhall_meetings, sa5_m where meeting_at = m));
-- minimum 1: the same meeting counts again
delete from townhall_meetings;
update program_settings set townhall_min_attendees = 1;
select app.job_townhall(now());
select test.eq('minimum off: a held meeting counts its absences', (select not_held from townhall_meetings, sa5_m where meeting_at = m), false);

update program_settings set townhall_min_attendees = 4, townhall_weekday = 3, townhall_time = '13:00';
delete from townhall_meetings;
delete from townhall_attendance;

-- REQ-560: submitting evidence closes the "answer in Stripe" To do

-- REQ-560: submitting evidence closes the "answer in Stripe" To do
create temp table sa5_d as select id from disputes where evidence_submitted_at is null and status = 'open' limit 1;
select test.ok('a dispute to test with exists', (select count(*) from sa5_d) = 1);
select app.raise_task(p_type => 'stripe_dispute', p_title => 'sa5 dispute', p_related_table => 'disputes', p_related_id => (select id from sa5_d), p_dedupe => 'sa5:dispute');
select test.eq('the To do is open', (select status from tasks where dedupe_key = 'sa5:dispute'), 'open');
update disputes set evidence_submitted_at = now() where id = (select id from sa5_d);
select test.eq('evidence submitted: the To do is done', (select status from tasks where dedupe_key = 'sa5:dispute'), 'done');

-- REQ-554: the invitation keeps the basic info; REQ-555: a manager invites a salesperson under themselves
select test.mk_user('sa5_mgr', 'va', 'sales');
select test.mk_user('sa5_other', 'va', 'sales');
select test.sa5('sa5_admin', 'admin_do', 'staff_manager_set', jsonb_build_object('user_id', test.id('sa5_mgr'), 'manager', true));
create temp table sa5_u as select gen_random_uuid() a, gen_random_uuid() b, gen_random_uuid() c;
grant select on sa5_u to public;
select app.admin_invite_account(test.id('sa5_admin'), (select jsonb_build_object('user_id', a, 'email', 'sa5_form@example.test', 'full_name', 'Sa5 Form', 'role', 'staff',
  'functions', jsonb_build_array('cs'), 'phone', '+14165550123', 'city', 'Mississauga', 'country', 'ca', 'started_on', '2026-12-07') from sa5_u));
select test.eq('Admin form: city, country and start date kept', (select location_city || '|' || location_country || '|' || started_on from staff_profiles where user_id = (select a from sa5_u)), 'Mississauga|CA|2026-12-07');
select test.eq('Admin form: phone kept', (select phone from users where id = (select a from sa5_u)), '+14165550123');
select test.throws('a bad country code is refused', format($$ select app.staff_basic_info_apply(%L, '{"country":"Canada"}') $$, (select a from sa5_u)), 'two-letter');

select app.manager_invite_account(test.id('sa5_mgr'), (select jsonb_build_object('user_id', b, 'email', 'sa5_sales@example.test', 'full_name', 'Sa5 Sales', 'work_mode', 'remote', 'city', 'Ottawa') from sa5_u));
select test.eq('the salesperson is on the manager''s team, sales only', (select manager_id::text || '|' || array_to_string(functions, ',') from staff_profiles where user_id = (select b from sa5_u)), test.id('sa5_mgr')::text || '|sales');
select test.eq('their city is kept', (select location_city from staff_profiles where user_id = (select b from sa5_u)), 'Ottawa');
select test.throws('someone who is not a manager cannot invite', format($$ select app.manager_invite_account(%L, %L) $$, test.id('sa5_other'),
  (select jsonb_build_object('user_id', c, 'email', 'sa5_x@example.test', 'full_name', 'Sa5 X') from sa5_u)), 'Only a manager');
select test.throws('a person who already has a role is refused', format($$ select app.manager_invite_account(%L, %L) $$, test.id('sa5_mgr'),
  jsonb_build_object('user_id', test.id('sa5_other'), 'email', 'sa5_other@example.test', 'full_name', 'Sa5 Other')), 'already has a role');
select test.ok('only service_role may call the manager invitation', not has_function_privilege('authenticated', 'app.manager_invite_account(uuid, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'app.invite_account_core(uuid, jsonb)', 'execute'));
