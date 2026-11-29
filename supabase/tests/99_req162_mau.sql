-- 99: monthly active users (5341, REQ-162): the stored website and app figures with signed-in users, the people of both
-- channels counted once, users by type, staff apart, Admin only, through the connector. Fixtures start with "mau"; its own sessions only.
select test.suite('99 req162 monthly active users');
create temp table mau_ps as select id, api_access_enabled e, api_calls_per_minute n from program_settings;
update program_settings set api_access_enabled = true, api_calls_per_minute = 600 where id is not null;
select test.mk_user('mau_admin', 'admin');
select test.mk_user('mau_cs', 'va', 'cs');
select test.mk_renter('mau_r');
select test.mk_owner('mau_o');
select test.mk_user('mau_staffer', 'va', 'fleet');
create function test.mau_h(p text) returns text language sql as $$ select encode(sha256(convert_to(p, 'utf8')), 'hex') $$;
select app.api_key_create(test.id('mau_admin'), test.id('mau_admin'), 'Read', array['admin:read'], test.mau_h('cc_live_mau_read'), 'cc_live_mau_');

-- an older visit, so that this month is not the first month the visits cover
insert into visitor_sessions (id, visitor_id, started_at) values (md5('mau:old')::uuid, md5('mau:bo')::uuid, now() - interval '70 days');
create temp table mau_before as select app.mau_months(test.id('mau_admin'), '{"months": 1}') -> 'months' -> 0 m;
select app.traction_refresh();
create temp table mau_stored as select app.mau_months(test.id('mau_admin'), '{"months": 1}') -> 'months' -> 0 m;

-- the renter on the website twice (two browsers) and the app once; the owner on the website; a browser that never signs in;
-- a staff member; a bot
insert into visitor_sessions (id, visitor_id, user_id, started_at, via) values
  (md5('mau:s1')::uuid, md5('mau:b1')::uuid, test.id('mau_r'), now(), 'web'),
  (md5('mau:s2')::uuid, md5('mau:b2')::uuid, test.id('mau_r'), now(), 'web'),
  (md5('mau:s3')::uuid, md5('mau:b3')::uuid, test.id('mau_r'), now(), 'app'),
  (md5('mau:s4')::uuid, md5('mau:b4')::uuid, test.id('mau_o'), now(), 'web'),
  (md5('mau:s5')::uuid, md5('mau:b5')::uuid, null, now(), 'web');
insert into visitor_sessions (id, visitor_id, user_id, started_at, exclude_reason) values
  (md5('mau:s6')::uuid, md5('mau:b6')::uuid, test.id('mau_staffer'), now(), 'staff'), (md5('mau:s7')::uuid, md5('mau:b7')::uuid, null, now(), 'bot');
select app.traction_refresh();
create temp table mau_r as select app.api_call(test.mau_h('cc_live_mau_read'), 'monthly_active_users', '{"months": 2}', 'test') r;
create function test.mau_d(p_key text, p_after jsonb) returns integer language sql as $$
  select coalesce((p_after ->> p_key)::integer, 0) - coalesce(((select m from mau_before) ->> p_key)::integer, 0) $$;
select test.eq('ok through the connector, 2 months, newest first', (select r ->> 'ok' || ' ' || jsonb_array_length(r #> '{result,months}') || ' ' || (r #>> '{result,months,0,in_progress}') from mau_r), 'true 2 true');
select test.eq('visitors: 5 browsers, the bot and the staff browser left out', test.mau_d('visitors', (select r #> '{result,months,0}' from mau_r)), 5);
select test.eq('signed-in users: the renter once, the owner once', test.mau_d('users', (select r #> '{result,months,0}' from mau_r)), 2);
select test.eq('by type: one renter, one owner', (select (r #>> '{result,months,0,users_by_type,renters}')::integer - coalesce((select (m #>> '{users_by_type,renters}')::integer from mau_before), 0) || '/'
  || ((r #>> '{result,months,0,users_by_type,owners}')::integer - coalesce((select (m #>> '{users_by_type,owners}')::integer from mau_before), 0)) from mau_r), '1/1');
select test.eq('staff apart', test.mau_d('staff_users', (select r #> '{result,months,0}' from mau_r)), 1);
select test.eq('stored: website visitors and signed-in users', (test.mau_d('visitors_web', (select r #> '{result,months,0}' from mau_r)) || '/' || test.mau_d('users_web', (select r #> '{result,months,0}' from mau_r))), '4/2');
select test.eq('stored: app devices and signed-in users', (test.mau_d('visitors_app', (select r #> '{result,months,0}' from mau_r)) || '/' || test.mau_d('users_app', (select r #> '{result,months,0}' from mau_r))), '1/1');
select test.ok('the Traction slide reads the new lines', (select count(*) = 2 from jsonb_array_elements(app.deck_traction('carmacars') -> 'metrics') x where x ->> 'code' in ('mau_users_web', 'mau_users_app')));
select test.eq('the Admin dashboard door answers', (public.door(test.id('mau_admin'), null, 'admin_read', 'mau_months', '{"months": 1}'::jsonb) #>> '{months,0,in_progress}'), 'true');
select test.eq('the call is logged', (select count(*) from api_calls where tool = 'monthly_active_users' and ok and user_id = test.id('mau_admin')), 1::bigint);
select test.throws('staff cannot read it', format('select app.mau_months(%L)', test.id('mau_cs')), 'Only an Admin reads the monthly active users');
select test.throws('staff cannot read it through the door', $$select public.door(test.id('mau_cs'), null, 'admin_read', 'mau_months', '{}'::jsonb)$$, null);
select test.ok('server only', not has_function_privilege('authenticated', 'app.mau_months(uuid, jsonb)', 'execute'));

delete from visitor_sessions where id in (select md5('mau:s' || g)::uuid from generate_series(1, 7) g);
select app.traction_refresh();
delete from visitor_sessions where id = md5('mau:old')::uuid;
update program_settings p set api_access_enabled = s.e, api_calls_per_minute = s.n from mau_ps s where p.id = s.id;
