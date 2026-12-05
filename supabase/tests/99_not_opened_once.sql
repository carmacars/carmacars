-- 99: REQ-166, one "Not opened" alert per request (migration 5300). Fixtures start with "h50a"; addresses are example.test.
select test.suite('99 not opened once');
update app_events set processed_at = now() where processed_at is null;
update notifications set read_at = now() where read_at is null and code in ('staff_alert_urgent', 'staff_lead_new', 'staff_owner_lead_new', 'staff_request_unfinished', 'staff_hot_visitor');
select test.mk_user('h50a_admin', 'admin');
select test.mk_user('h50a_s1', 'va', 'sales');
select test.mk_user('h50a_s2', 'va', 'sales');
select test.mk_user('h50a_s3', 'va', 'sales');
select test.mk_owner('h50a_owner');
select test.mk_vehicle('h50a_car', 'h50a_owner');
select test.mk_renter('h50a_rita');
select test.mk_booking('CC-H50A1', 'h50a_car', 'h50a_rita', '2031-03-01 10:00', '2031-03-03 10:00', 'offered');
create temp table h50a_s as select alert_escalate_minutes, alert_escalate_enabled from program_settings;
-- nobody is on duty, so the hand-off step has no one to pass it to and the Admin step is the one under test
update chat_staff_prefs set last_seen_at = now() - interval '2 days';
update program_settings set alert_escalate_minutes = 1, alert_escalate_enabled = true;
-- three requests, each sent to the three Sales people: A nobody opens, B one of them opens, C is answered (its booking is no longer requested)
create or replace function test.h50a_req(p_tag text, p_entity uuid) returns void language plpgsql as $$
declare v_ev bigint; u text;
begin
  insert into app_events (code, entity, entity_id, payload, dedupe_key)
    values ('staff_alert_urgent', 'booking', p_entity, jsonb_build_object('rule', 'booking_requested'), 'h50a:' || p_tag) returning id into v_ev;
  foreach u in array array['h50a_s1', 'h50a_s2', 'h50a_s3'] loop
    insert into notifications (user_id, code, title, body, entity, entity_id, event_id, dedupe_key, created_at)
      values (test.id(u), 'staff_alert_urgent', 'New request h50a ' || p_tag, 'b', 'booking', p_entity, v_ev, 'h50a:' || p_tag || ':' || u, now() - interval '5 minutes');
  end loop;
end $$;
select test.h50a_req('A', test.id('h50a_ea'));
select test.h50a_req('B', test.id('h50a_eb'));
select test.h50a_req('C', test.id('booking:CC-H50A1'));
update notifications set read_at = now() where dedupe_key = 'h50a:B:h50a_s2';
select app.job_staff_alerts();
select app.process_events(1000);
select test.eq('nobody opened it: the Admin has exactly one Not opened alert',
  (select count(*) from notifications n where n.user_id = test.id('h50a_admin') and n.title = 'Not opened: New request h50a A'), 1::bigint);
select test.eq('and it names all three people',
  (select bool_and(n.body like '%H50a S1%' and n.body like '%H50a S2%' and n.body like '%H50a S3%') from notifications n where n.user_id = test.id('h50a_admin') and n.title = 'Not opened: New request h50a A'), true);
select app.job_staff_alerts();
select app.process_events(1000);
select test.eq('the job again adds none',
  (select count(*) from notifications n where n.user_id = test.id('h50a_admin') and n.title = 'Not opened: New request h50a A'), 1::bigint);
select test.eq('opened by one of the three: none',
  (select count(*) from notifications n where n.user_id = test.id('h50a_admin') and n.title = 'Not opened: New request h50a B'), 0::bigint);
select test.eq('answered request: none',
  (select count(*) from notifications n where n.user_id = test.id('h50a_admin') and n.title = 'Not opened: New request h50a C'), 0::bigint);
-- migration 5330: the on-duty hand-off is also one per request. A Customer service person is on duty; request D has an event, request E has none (title and code within 10 minutes group it)
update program_settings set alert_escalate_minutes = 3;  -- the requests are 5 minutes old: past the hand-off step (3), not yet past the Admin step (6)
select test.mk_user('h50a_duty', 'va', 'cs');
insert into chat_staff_prefs (user_id, last_seen_at) values (test.id('h50a_duty'), now()) on conflict (user_id) do update set last_seen_at = now();
select test.h50a_req('D', test.id('h50a_ed'));
select test.h50a_req('E', test.id('h50a_ee'));
update notifications set event_id = null, code = 'staff_hot_visitor' where dedupe_key like 'h50a:E:%';  -- no event: the rule is the code, and that rule hands off to Customer service on duty
select app.job_staff_alerts();
select app.process_events(1000);
select test.eq('on duty: three recipients of a request give one Passed to you (with an event)',
  (select count(*) from notifications n where n.user_id = test.id('h50a_duty') and n.title = 'Passed to you: New request h50a D'), 1::bigint);
select test.eq('on duty: one Passed to you when the notifications have no event',
  (select count(*) from notifications n where n.user_id = test.id('h50a_duty') and n.title = 'Passed to you: New request h50a E'), 1::bigint);
select app.job_staff_alerts();
select app.process_events(1000);
select test.eq('on duty: the job again adds none',
  (select count(*) from notifications n where n.user_id = test.id('h50a_duty') and n.title like 'Passed to you: New request h50a %'), 2::bigint);
select test.eq('after the hand-off the Admin has no Not opened alert yet',
  (select count(*) from notifications n where n.user_id = test.id('h50a_admin') and n.title like 'Not opened: New request h50a E'), 0::bigint);
update program_settings set alert_escalate_minutes = h.alert_escalate_minutes, alert_escalate_enabled = h.alert_escalate_enabled from h50a_s h;
