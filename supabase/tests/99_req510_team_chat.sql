-- 99: migration 5673 (REQ-510): a staff member whose only open step is the Team WhatsApp group gets one follow-up with a
-- deadline, then loses access; joining closes it; the Admin list shows who is outside. Fixtures "s510".
select test.suite('99 req510 team chat follow-up (5673)');
select test.mk_user('s510_admin', 'admin');
select test.mk_user('s510_out', 'field', null, 'driver');
select test.mk_user('s510_in', 'field', null, 'driver');
select test.mk_user('s510_new', 'field', null, 'driver');
update staff_profiles set onboarding_exempt = false, onboarding_approved_at = null, started_on = app.today() - 30 where user_id in (test.id('s510_out'), test.id('s510_in'), test.id('s510_new'));
create temp table s510_gates as select academy_gate a, staff_agreement_gate g from program_settings where id = (app.settings()).id;
update program_settings set academy_gate = false, staff_agreement_gate = false, team_chat_followup_days = 3;
update app_events set processed_at = now() where processed_at is null;
update staff_profiles set whatsapp_joined = array['team'] where user_id = test.id('s510_in');
update staff_profiles set whatsapp_joined = '{}' where user_id in (test.id('s510_out'), test.id('s510_new'));
create function test.s510_state(p_user text) returns text language sql stable as $$
  select coalesce((select outcome from staff_team_chat_followups where user_id = test.id(p_user)), case when exists (select 1 from staff_team_chat_followups where user_id = test.id(p_user)) then 'open' else 'none' end) $$;
select test.ok('the gates are off, so only the chat is missing', app.team_chat_missing(test.id('s510_out')) and not app.team_chat_missing(test.id('s510_in')));
select app.job_team_chat_followups(now());
select test.eq('outside the chat: one follow-up, open', test.s510_state('s510_out'), 'open');
select test.eq('in the chat: none', test.s510_state('s510_in'), 'none');
select test.ok('the deadline is 3 days out', (select deadline between now() + interval '2 days 23 hours' and now() + interval '3 days 1 hour' from staff_team_chat_followups where user_id = test.id('s510_out')));
select test.ok('the follow-up alerts were made', (select count(*) from app_events e where e.payload ->> 'rule' = 'team_chat_followup') >= 2);
select test.eq('the Admin list shows who is outside', (app.door(test.id('s510_admin'), 'aal2', 'admin_read', 'staff_team_chat') ? test.id('s510_out')::text), true);
select app.job_team_chat_followups(now() + interval '1 hour');
select test.eq('a second run makes no second follow-up', (select count(*) from staff_team_chat_followups where user_id = test.id('s510_out')), 1::bigint);
-- one joins before the deadline, one does not
update staff_profiles set whatsapp_joined = array['team'] where user_id = test.id('s510_new');
select app.job_team_chat_followups(now() + interval '1 hour');
select test.eq('joining closes the follow-up', test.s510_state('s510_new'), 'joined');
select app.job_team_chat_followups(now() + interval '4 days');
select test.eq('past the deadline: outcome access ended', test.s510_state('s510_out'), 'access_ended');
select test.eq('their access ended', (select is_active::text from staff_profiles where user_id = test.id('s510_out')), 'false');
select test.eq('with the reason on record', (select end_reason from staff_profiles where user_id = test.id('s510_out')), 'Did not join the Team WhatsApp group by the deadline');
select test.eq('the person in the chat keeps access', (select is_active::text from staff_profiles where user_id = test.id('s510_in')), 'true');
update program_settings set academy_gate = (select a from s510_gates), staff_agreement_gate = (select g from s510_gates);
