-- 99: who a new booking request alerts at once (5644, REQ-016): salaried or hourly staff and the customer service, fleet and
-- finance functions; not anyone paid by commission only. Fixtures start with "ras".
select test.suite('99 request alert salaried');
select test.mk_user('ras_cs', 'va', 'cs');
select test.mk_user('ras_cs_comm', 'va', 'cs');
select test.mk_user('ras_sales', 'va', 'sales');
select test.mk_user('ras_sales_sal', 'va', 'sales');
select test.mk_user('ras_fleet', 'va', 'fleet');
update staff_profiles set commission_bps = 1000 where user_id = test.id('ras_cs_comm');
update staff_profiles set monthly_salary_cents = 300000 where user_id = test.id('ras_sales_sal');
select test.ok('customer service with no commission is instant', app.request_alert_instant(test.id('ras_cs')));
select test.ok('fleet with no commission is instant', app.request_alert_instant(test.id('ras_fleet')));
select test.ok('customer service paid by commission only waits', not app.request_alert_instant(test.id('ras_cs_comm')));
select test.ok('Sales with no salary waits', not app.request_alert_instant(test.id('ras_sales')));
select test.ok('Sales with a salary is instant', app.request_alert_instant(test.id('ras_sales_sal')));
update users set status = 'suspended' where id = test.id('ras_cs');
select test.ok('a suspended person is not alerted', not app.request_alert_instant(test.id('ras_cs')));
