-- 99: the Growth operator (5840, 5841, REQ-682). The function, the staff role it gives, the academy path and enrolment,
-- the Growth page (its reads, Growth and Admins only), the pages it opens (Marketing, the owner leads) and what it is
-- refused (money lists and actions; a function missing from va_list and va_do is refused, never let through).
-- Fixtures start with "g682_"; no real names.
select test.suite('99 Growth operator (5841)');

select test.mk_user('g682_admin', 'admin');
select test.mk_user('g682_grow', 'va', 'growth');
select test.mk_user('g682_sales', 'va', 'sales');
select test.mk_user('g682_fin', 'va', 'finance');
create function test.g682(p_who text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb language sql as $$
  select app.door(test.id(p_who), 'aal2', p_call, p_name, p) $$;

-- ================================================================ the function and the role
select test.eq('Growth is a staff function: the staff role, the office kind', (select array_to_string(functions, ',') || ':' || va_function::text || ':' || staff_type
  from staff_profiles where user_id = test.id('g682_grow')), 'growth:growth:va');
select test.ok('holding Growth gives the staff (va) role', exists (select 1 from user_roles where user_id = test.id('g682_grow') and role = 'va'));
select test.throws('an unknown function is still refused', $$update staff_profiles set functions = array['marketing'] where user_id = test.id('g682_grow')$$, '%check constraint%');
select test.lives('an Admin gives a salesperson Growth too', format($$select app.staff_set_functions(%L, '{"user_id": "%s", "functions": ["sales", "growth"], "sales_work_mode": "remote"}')$$,
  test.id('g682_admin'), test.id('g682_sales')));
select test.eq('both functions held', (select array_to_string(functions, ',') from staff_profiles where user_id = test.id('g682_sales')), 'sales,growth');
select test.lives('a task can go to the Growth queue', format($$select app.task_create(%L, '{"title": "Post the new car", "queue": "growth"}')$$, test.id('g682_admin')));

-- ================================================================ the academy and the notice
select test.eq('the Growth path is on their academy', app.academy_paths_of(test.id('g682_grow')), array['growth']);
select test.ok('enrolled on the Growth path when given it (hired with it, or added later)',
  (select count(*) from academy_enrollments where path_code = 'growth' and user_id in (test.id('g682_grow'), test.id('g682_sales'))) = 2);
select test.ok('the Growth path has its section and a quiz of five', (select count(*) from academy_questions q join academy_path_sections ps on ps.section_id = q.section_id where ps.path_code = 'growth') = 5);
select test.ok('the staff alert rule for a new Growth operator exists', exists (select 1 from staff_alert_rules where rule = 'growth_role_given' and enabled));

-- ================================================================ the Growth page
select test.eq('the Growth page reads for Growth: leads, the salespeople, each car, the meetings',
  (select string_agg(k, ',' order by k) from jsonb_object_keys(test.g682('g682_grow', 'va_read', 'growth_home', '{"_va": "growth"}')) k),
  'admin_call,cars,leads,sales_team,since,townhall');
select test.ok('an Admin reads it too', test.g682('g682_admin', 'admin_read', 'growth_home') ? 'cars');
select test.throws('Finance cannot read the Growth page', $$select test.g682('g682_fin', 'va_read', 'growth_home')$$, '%Growth operator and Admins%');
select test.ok('the salespeople list shows the salesperson', (select bool_or(x ->> 'name' = 'G682 Sales') from jsonb_array_elements(test.g682('g682_grow', 'va_read', 'growth_home') -> 'sales_team') x));

-- ================================================================ what Growth opens and what it is refused
select test.ok('Growth opens the Marketing tab and the owner leads', app.mp_is_team(test.id('g682_grow')) and app.owner_leads_full(test.id('g682_grow')));
select test.ok('Finance still does not open the Marketing tab', not app.mp_is_team(test.id('g682_fin')));
select test.ok('Growth lists leads', test.g682('g682_grow', 'va_list', 'leads', '{"_va": "growth"}') ? 'rows');
select test.throws('Growth lists no payments', $$select test.g682('g682_grow', 'va_list', 'payments', '{"_va": "growth"}')$$, '%does not list payments%');
select test.throws('Growth lists no bookings', $$select test.g682('g682_grow', 'va_list', 'bookings', '{"_va": "growth"}')$$, '%does not list bookings%');
select test.throws('Growth approves no refund', $$select test.g682('g682_grow', 'va_do', 'refund_approve', '{"_va": "growth"}')$$, '%growth assistant cannot%');
select test.throws('Growth sends no offer', $$select test.g682('g682_grow', 'va_do', 'send_offer', '{"_va": "growth"}')$$, '%growth assistant cannot%');
select test.ok('Growth is not Sales', not app.user_va_has(test.id('g682_grow'), 'sales') and app.user_va_has(test.id('g682_grow'), 'growth'));
