-- 99_req1568_site_faults_quiet (8057): faults the site or a thread fixes ring no Admin; machine texts wait for no answer.
select test.suite('99 req1568 site faults are quiet');
select test.mk_user('quiet_admin', 'admin');

create function pg_temp.escalate(p_source text, p_key text) returns text language plpgsql as $$
declare v uuid;
begin
  insert into heal_incidents (fingerprint, source, key, title, detail, status)
  values ('quiet:' || p_source || p_key, p_source, p_key, 'Quiet test ' || p_key, 'quiet test', 'open') returning id into v;
  perform app.heal_escalate(v, 'No safe fix is known for it.');
  return (select format('%s|%s|%s', (select count(*) from tasks t where t.related_id = v),
                        (select count(*) from bug_reports b where b.context ->> 'incident' = v::text),
                        (select count(*) from app_events e where e.payload ->> 'rule' = 'self_heal_escalated' and e.entity_id = v)));
end $$;
select test.eq('a Google 404 is filed and rings nobody', pg_temp.escalate('gsc', 'car_page'), '1|1|0');
select test.eq('a busy crawler is filed and rings nobody', pg_temp.escalate('server', 'crawler_busy'), '1|1|0');
select test.eq('a website that is down still rings', pg_temp.escalate('server', 'web_unhealthy'), '1|1|1');

select test.ok('a sign-in notice and a shop receipt come from a machine',
  app.sender_is_automated('+12175550100', '[Airwallex] We noticed a new login from: Toronto. Login time was 9:37pm')
  and app.sender_is_automated('+16175550100', 'Receipt for Order #46 at a cafe: https://example.test/r'));
select test.ok('a person who writes about a receipt is not a machine',
  not app.sender_is_automated('+14165550100', 'Can I get the receipt for my order?'));
select test.ok('"Respect" asks nothing, a question still does',
  app.message_is_closing('Respect.') and not app.message_is_closing('With respect, where is my deposit?'));
select test.eq('the agents own faults go to the tech queue',
  (select count(*) from task_rules where task_type in ('follow_ups_late', 'agent_over_person') and queue = 'tech'), 2::bigint);

-- a question about money has answers to tap, and answering it leaves its To do for the approval
insert into tasks (queue, task_type, title) values ('finance', 'agent_handback', 'quiet money to do');
insert into agent_escalations (role, source, source_ref, title, detail) values ('finance', 'staff', null, 'quiet money', 'quiet money');
select app.agent_question_open(e, 'Refund them $50?', 'money_out', null, (select id from tasks where title = 'quiet money to do'))
  from agent_escalations e where e.title = 'quiet money';
select test.ok('the money question has answers to tap',
  (select jsonb_array_length(options) >= 2 and allow_text from agent_questions where money_task_id = (select id from tasks where title = 'quiet money to do')));
select app.agent_question_answer(test.id('quiet_admin'), id, 'go', null, 'web') from agent_questions where money_task_id = (select id from tasks where title = 'quiet money to do');
select test.eq('an Admin''s tap answers it and the To do stays open',
  (select q.status || '|' || t.status from agent_questions q join tasks t on t.id = q.money_task_id where t.title = 'quiet money to do'), 'answered|open');
select test.eq('an unconfirmed job rings no Admin', (select who::text from staff_alert_rules where rule = 'field_job_not_covered'), '{assigned,fn:fleet}');
