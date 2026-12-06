-- 99: REQ-162 (5830): unique visitors and signed-in active users of the last 30 days. Fixtures start with "vau". The counts are
-- read before and after the fixtures, so what other suites left in visitor_sessions does not matter.
select test.suite('99 req162 active users');
select test.mk_user('vau_admin', 'admin');
select test.mk_user('vau_fleet', 'va', 'fleet');
select test.mk_user('vau_renter_only', 'renter');
select test.mk_renter('vau_r');
select test.mk_owner('vau_o');
create function test.vau_n(p_path text) returns bigint language sql stable as $$
  select (app.visitor_active_users(test.id('vau_admin')) #>> string_to_array(p_path, '.'))::bigint $$;
-- a session 40 days ago, so the kept visits reach back past the 30 days
insert into visitor_sessions (id, visitor_id, started_at, last_seen_at) values (test.id('vau_old'), test.id('vau_v_old'), now() - interval '40 days', now() - interval '40 days');
create temp table vau_before as select test.vau_n('unique_visitors') as v, test.vau_n('signed_in_active.renters') as r, test.vau_n('signed_in_active.owners') as o,
  test.vau_n('signed_in_active.staff') as s, test.vau_n('signed_in_active.total') as t;
-- visitor 1: two visits (one browser); visitor 2: 35 days ago (outside); a bot; a staff visit; three signed-in people
insert into visitor_sessions (id, visitor_id, started_at, last_seen_at, exclude_reason) values
  (test.id('vau_s1'), test.id('vau_v1'), now() - interval '2 days', now() - interval '2 days', null),
  (test.id('vau_s2'), test.id('vau_v1'), now() - interval '1 day', now() - interval '1 day', null),
  (test.id('vau_s3'), test.id('vau_v2'), now() - interval '35 days', now() - interval '35 days', null),
  (test.id('vau_s4'), test.id('vau_v3'), now() - interval '1 day', now() - interval '1 day', 'bot');
insert into visitor_sessions (id, visitor_id, user_id, started_at, last_seen_at, exclude_reason) values
  (test.id('vau_s5'), test.id('vau_v4'), (select user_id from renters where id = test.id('renter:vau_r')), now() - interval '3 days', now() - interval '3 days', null),
  (test.id('vau_s6'), test.id('vau_v5'), (select user_id from owners where id = test.id('owner:vau_o')), now() - interval '4 days', now() - interval '4 days', null),
  (test.id('vau_s7'), test.id('vau_v6'), test.id('vau_fleet'), now() - interval '1 day', now() - interval '1 day', 'staff'),
  (test.id('vau_s8'), test.id('vau_v4'), (select user_id from renters where id = test.id('renter:vau_r')), now() - interval '1 day', now() - interval '1 day', null);
select test.eq('visitors: a browser seen twice counts once; a bot, a staff visit and a visit 35 days ago are left out; the signed-in browsers count',
  test.vau_n('unique_visitors') - (select v from vau_before), 3::bigint);
select test.eq('signed in: the renter counts once for two visits', test.vau_n('signed_in_active.renters') - (select r from vau_before), 1::bigint);
select test.eq('signed in: the owner', test.vau_n('signed_in_active.owners') - (select o from vau_before), 1::bigint);
select test.eq('signed in: the staff member, whose visit is left out of the visitors', test.vau_n('signed_in_active.staff') - (select s from vau_before), 1::bigint);
select test.eq('signed in: the total counts each person once', test.vau_n('signed_in_active.total') - (select t from vau_before), 3::bigint);
select test.eq('the window is 30 days, today included', (app.visitor_active_users(test.id('vau_admin')) ->> 'days')::integer, 30);
select test.throws('a renter cannot read it', format('select app.visitor_active_users(%L)', test.id('vau_renter_only')), 'Only staff');
select test.eq('the door gives Admin the same figure',
  (public.door(test.id('vau_admin'), null, 'admin_read', 'visitor_active_users', '{}'::jsonb) ->> 'unique_visitors')::bigint, test.vau_n('unique_visitors'));
select test.ok('the connector read goes through the wrapped api_call', to_regprocedure('app.api_call_pre5830(text, text, jsonb, text)') is not null);
select test.ok('no browser role runs the new functions',
  not has_function_privilege('anon', 'app.visitor_active_users(uuid)', 'execute') and not has_function_privilege('authenticated', 'app.visitor_active_users(uuid)', 'execute'));
