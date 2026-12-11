-- 99: REQ-715 (5652): two calls from the site in a row that did not connect raise one Admin To do. Fixtures start with "cf".
select test.suite('99 REQ-715 calls failing alert');
select test.mk_user('cf_staff', 'admin');
insert into outbound_calls (staff_user_id, to_number, staff_number, via, status)
select test.id('cf_staff'), '+16475550698', 'browser', 'browser', 'starting' from generate_series(1, 2);
update outbound_calls set status = 'failed', ended_at = now() where staff_user_id = test.id('cf_staff') and id = (select id from outbound_calls where staff_user_id = test.id('cf_staff') order by created_at, id limit 1);
select test.eq('one failure raises nothing', (select count(*) from tasks where task_type = 'calls_failing'), 0::bigint);
update outbound_calls set status = 'failed', ended_at = now() where staff_user_id = test.id('cf_staff') and status = 'starting';
select test.eq('two in a row raise one Admin To do', (select count(*) from tasks where task_type = 'calls_failing' and queue = 'admin'), 1::bigint);
