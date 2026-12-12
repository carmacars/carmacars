-- 99: REQ-715 (5652): two calls from the site in a row that did not connect raise one Admin To do. Fixtures start with "cf".
select test.suite('99 REQ-715 calls failing alert');
select test.mk_user('cf_staff', 'admin');
insert into outbound_calls (staff_user_id, to_number, staff_number, via, status)
select test.id('cf_staff'), '+16475550698', 'browser', 'browser', 'starting' from generate_series(1, 2);
update outbound_calls set status = 'failed', ended_at = now() where staff_user_id = test.id('cf_staff') and id = (select id from outbound_calls where staff_user_id = test.id('cf_staff') order by created_at, id limit 1);
select test.eq('one failure raises nothing', (select count(*) from tasks where task_type = 'calls_failing'), 0::bigint);
update outbound_calls set status = 'failed', ended_at = now() where staff_user_id = test.id('cf_staff') and status = 'starting';
select test.eq('two in a row raise one Admin To do', (select count(*) from tasks where task_type = 'calls_failing' and queue = 'admin'), 1::bigint);
-- REQ-980 (6476, 6477): "Sent by" carries the name and the position
select test.mk_user('cf_sales', 'va', 'sales');
update staff_profiles set functions = '{sales,cs}' where user_id = test.id('cf_sales');
select test.eq('sent-by line of a sales person', app.sent_by_line(test.id('cf_sales')), 'Cf Sales, Sales & Customer Service');
select test.eq('sent-by line of an Admin', app.sent_by_line(test.id('cf_staff')), 'Cf Staff, Admin');
select test.eq('sent-by line of nobody', app.sent_by_line(gen_random_uuid()), null::text);
select test.ok('the chat staff view returns the Sent by line', (select pg_get_functiondef(oid) like '%app.sent_by_line(m.staff_id)%' from pg_proc where proname = 'chat_messages_json_pre0370'));
