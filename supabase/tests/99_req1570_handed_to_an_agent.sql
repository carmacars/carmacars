-- 99: REQ-1570 (migration 8061): handing a conversation to an agent makes it work at once; an agent that is gone is nobody's colleague.
select test.suite('99 req1570 handed to an agent');
select test.mk_user('hg_admin', 'admin');
select test.mk_user('hg_layla', 'va', 'cs');
select test.mk_user('hg_gone', 'va', 'cs');
select test.mk_user('hg_person', 'va', 'cs');
select test.mk_renter('hg_r');
update agent_roles set user_id = test.id('hg_layla'), enabled = true where role = 'cs';
update agent_roles set user_id = test.id('hg_gone') where role = 'field';

select public.server_msg(test.id('hg_admin'), 'assign', jsonb_build_object('key', 'r:' || test.id('renter:hg_r'), 'to', test.id('hg_person')));
select test.eq('a hand-over to a person queues nothing', (select count(*) from agent_escalations where title like 'The help is in: this conversation%'), 0::bigint);
select public.server_msg(test.id('hg_admin'), 'assign', jsonb_build_object('key', 'r:' || test.id('renter:hg_r'), 'to', test.id('hg_layla'), 'body', 'Offer the sedan'));
select test.eq('a hand-over to an agent queues its work first in line',
  (select role || '/' || source || '/' || priority || '/' || status from agent_escalations where title like 'The help is in: this conversation%'), 'cs/inbox/1/queued');
select test.ok('with the conversation and the note',
  (select detail like '%r:' || test.id('renter:hg_r') || '%' and detail like '%Offer the sedan%' from agent_escalations where title like 'The help is in: this conversation%'));

select app.agent_gone_accounts_end();
select test.ok('the gone agent is not staff for Messages', not app.msg_staff(test.id('hg_gone')));
select test.ok('and not in the list of colleagues',
  not public.server_msg(test.id('hg_admin'), 'people') @> jsonb_build_array(jsonb_build_object('id', test.id('hg_gone'))));
select test.ok('who works stays in it',
  public.server_msg(test.id('hg_admin'), 'people') @> jsonb_build_array(jsonb_build_object('id', test.id('hg_layla'))));
select test.eq('the hourly limit leaves room for follow-ups', (select min(max_per_hour) from agent_roles where role in ('cs', 'sales')), 60);

-- a task that names the renter by phone lets the agent write to them
update renters set mobile = '+16475550142' where id = test.id('renter:hg_r');
update agent_escalations set status = 'done' where status = 'running';
insert into agent_escalations (role, source, source_ref, title, detail, status, claimed_by, claimed_at)
  values ('cs', 'staff', 'hg-phone', 'Text the renter', 'Text 647-555-0142 about the 4 pm pickup', 'running', test.id('hg_layla'), now());
select test.ok('a task with the phone number counts', app.agent_person_asked(array['t:+16475550142'], test.id('hg_layla')));
update agent_escalations set detail = 'Text 647-555-01429 about it' where source_ref = 'hg-phone';
select test.ok('another number does not', not app.agent_person_asked(array['t:+16475550142'], test.id('hg_layla')));
select test.ok('field questions reach an Admin only when passed up',
  pg_get_functiondef('app.ask_list(uuid)'::regprocedure) like '%a.passed_up_at is not null%');
