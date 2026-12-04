-- 99: company subscriptions (5842, REQ-475). Saved by Admin or Finance, flagged to cancel (an Admin To do due on the
-- renewal date), marked cancelled (the To do closes), and the daily job notes each renewal as an expense and moves the
-- date on. Nothing signs in to a provider or moves money. Fixtures start with "s475_"; no real names.
select test.suite('99 Subscriptions (5842)');

select test.mk_user('s475_admin', 'admin');
select test.mk_user('s475_fin', 'va', 'finance');
select test.mk_user('s475_sales', 'va', 'sales');
create function test.s475(p_who text, p_name text, p jsonb default '{}'::jsonb) returns jsonb language sql as $$
  select app.door(test.id(p_who), 'aal2', case when p_name = 'subscriptions' then 'ops_read' else 'ops_do' end, p_name, p) $$;
create table test.s475_ids (k text primary key, id uuid);

insert into test.s475_ids select 'a', (test.s475('s475_fin', 'subscription_save',
  jsonb_build_object('name', 'S475 Job board', 'amount_cents', 9900, 'hst_cents', 1287, 'cadence', 'monthly', 'renews_on', (app.today() - 1)::text)) ->> 'id')::uuid;
insert into test.s475_ids select 'b', (test.s475('s475_admin', 'subscription_save',
  jsonb_build_object('name', 'S475 Design tool', 'amount_cents', 12000, 'cadence', 'yearly', 'renews_on', (app.today() + 40)::text)) ->> 'id')::uuid;

select test.ok('Finance and Admin add subscriptions', (select count(*) from company_subscriptions where name like 'S475 %') = 2);
select test.throws('Sales cannot read subscriptions', $$select test.s475('s475_sales', 'subscriptions')$$, '%Admins and Finance%');
select test.throws('Sales cannot add one', $$select test.s475('s475_sales', 'subscription_save', '{"name": "x", "amount_cents": 1, "renews_on": "2027-01-01"}')$$, '%Admins and Finance%');
select test.throws('a renewal date is needed', $$select test.s475('s475_fin', 'subscription_save', '{"name": "x", "amount_cents": 1}')$$, '%renewal date%');
select test.ok('the list shows the renewal date and the status',
  (select bool_and(x ? 'renews_on' and x ->> 'status' = 'active') from jsonb_array_elements(test.s475('s475_admin', 'subscriptions') -> 'rows') x where x ->> 'name' like 'S475 %'));

-- flag to cancel
select test.throws('a reason is needed to flag', format($$select test.s475('s475_fin', 'subscription_flag', '{"id": "%s"}')$$, (select id from test.s475_ids where k = 'b')), '%not needed%');
select test.lives('Finance flags the design tool', format($$select test.s475('s475_fin', 'subscription_flag', '{"id": "%s", "reason": "Not used"}')$$, (select id from test.s475_ids where k = 'b')));
select test.ok('an Admin To do is raised, due on the renewal date',
  (select t.queue = 'admin' and t.status = 'open' and t.due_at::date = (s.renews_on::timestamp at time zone 'America/Toronto')::date
     from company_subscriptions s join tasks t on t.id = s.task_id where s.id = (select id from test.s475_ids where k = 'b')));
select test.eq('the list shows it as to cancel', (select x ->> 'status' from jsonb_array_elements(test.s475('s475_admin', 'subscriptions') -> 'rows') x where x ->> 'name' = 'S475 Design tool'), 'to_cancel');
select test.lives('flagging twice does not raise a second To do', format($$select test.s475('s475_fin', 'subscription_flag', '{"id": "%s", "reason": "Still not used"}')$$, (select id from test.s475_ids where k = 'b')));
select test.eq('one To do', (select count(*)::int from tasks where dedupe_key = 'subscription_cancel:' || (select id from test.s475_ids where k = 'b')), 1);

-- mark cancelled
select test.lives('Admin marks it cancelled', format($$select test.s475('s475_admin', 'subscription_cancelled', '{"id": "%s"}')$$, (select id from test.s475_ids where k = 'b')));
select test.eq('the To do is done', (select t.status from company_subscriptions s join tasks t on t.id = s.task_id where s.id = (select id from test.s475_ids where k = 'b')), 'done');
select test.throws('a cancelled subscription is not flagged again', format($$select test.s475('s475_fin', 'subscription_flag', '{"id": "%s", "reason": "x"}')$$, (select id from test.s475_ids where k = 'b')), '%already cancelled%');

-- the daily job
select test.ok('the job notes the due renewal', app.job_subscriptions() >= 1);
select test.ok('the expense has the charge amount and HST',
  (select e.amount_cents = 9900 and e.hst_cents = 1287 and e.description = 'Subscription renewal: S475 Job board'
     from company_subscriptions s join company_expenses e on e.id = s.last_expense_id where s.id = (select id from test.s475_ids where k = 'a')));
select test.eq('the renewal date moves on one month', (select renews_on from company_subscriptions where id = (select id from test.s475_ids where k = 'a')), ((app.today() - 1) + interval '1 month')::date);
select test.eq('a second run notes nothing more for it', (select app.job_subscriptions() - app.job_subscriptions() + (select count(*)::int from company_expenses where description = 'Subscription renewal: S475 Job board')), 1);
select test.eq('a cancelled subscription is not noted', (select count(*)::int from company_expenses where description = 'Subscription renewal: S475 Design tool'), 0);
select test.ok('RLS is on the table', (select relrowsecurity from pg_class where oid = 'public.company_subscriptions'::regclass));
