-- 99: payroll (1503, monthly since 6680 REQ-1008). Salaried office staff are paid their monthly salary (by the days employed),
-- field staff keep their hours and rate; on the 10th the run of the month before is built with an Admin To do; approving sends
-- verified bank accounts through Airwallex and lists the rest to pay by hand; nothing is paid twice; Finance prepares the run (start, adjust, send for approval), only an Admin approves and records
-- the payments (one by one or all at once); nothing is paid by itself; each person reads their own pay stubs.
-- Fixtures start with "prx"; every address is example.test; amounts are made up.
select test.suite('99 r35c payroll');

create function test.prx_do(p_user text, p_name text, p jsonb default '{}') returns jsonb language sql as $$ select public.door(test.id(p_user), null, 'ops_do', p_name, p) $$;
create function test.prx_read(p_user text, p_name text, p jsonb default '{}') returns jsonb language sql as $$ select public.door(test.id(p_user), null, 'ops_read', p_name, p) $$;
-- two months back: the field pay suite (0165) uses the last and the current periods
create function test.prx_prev() returns date language sql stable as $$ select (date_trunc('month', app.today()) - interval '2 months')::date $$;
create function test.prx_len() returns integer language sql stable as $$ select ((test.prx_prev() + interval '1 month')::date - test.prx_prev()) $$;

select test.mk_user('prx_admin', 'admin');
select test.mk_user('prx_cs', 'va', 'cs');
select test.mk_user('prx_fleet', 'va', 'fleet');
select test.mk_user('prx_fin', 'va', 'finance');
select test.mk_user('prx_new', 'va', 'cs');
select test.mk_user('prx_ann', 'field');
update staff_profiles set functions = array[va_function::text] where user_id in (test.id('prx_cs'), test.id('prx_fleet'), test.id('prx_fin'), test.id('prx_new'));
-- the new hire started on the 8th day of the month
update staff_profiles set started_on = test.prx_prev() + 7 where user_id = test.id('prx_new');
update program_settings set va_salary_defaults = '{"cs": 123400, "fleet": 234500}'::jsonb, va_salary_currency = 'USD';
-- field hours in the period: 8 hours
select test.prx_do('prx_admin', 'field_shift_add', jsonb_build_object('staff', test.id('prx_ann'), 'started_at', app.local_midnight(test.prx_prev() + 2) + interval '9 hours',
  'ended_at', app.local_midnight(test.prx_prev() + 2) + interval '17 hours'));
insert into staff_clock_entries (user_id, started_at, ended_at, created_by)
values (test.id('prx_cs'), app.local_midnight(test.prx_prev() + 1) + interval '8 hours', app.local_midnight(test.prx_prev() + 1) + interval '18 hours', test.id('prx_cs'));
-- REQ-1130 (6685): a salary needs a signed staff agreement (onboarding-exempt counts) and clocked time in the period
update staff_profiles set onboarding_exempt = true where user_id in (test.id('prx_cs'), test.id('prx_fleet'), test.id('prx_fin'), test.id('prx_new'));
insert into staff_clock_entries (user_id, started_at, ended_at, created_by)
select test.id(u), app.local_midnight(test.prx_prev() + 9) + interval '9 hours', app.local_midnight(test.prx_prev() + 9) + interval '10 hours', test.id(u)
  from unnest(array['prx_fleet', 'prx_fin', 'prx_new']) u;

-- ================================================================ 1. the salary
select test.eq('the period is the calendar month', (select format('%s|%s', period_start, period_end) from app.fp_period(test.prx_prev() + 9)),
  format('%s|%s', test.prx_prev(), test.prx_prev() + test.prx_len() - 1));
select test.eq('a month pays the monthly salary (role default 1234.00)', (app.pay_salary_period(test.id('prx_cs'), test.prx_prev(), test.prx_prev() + test.prx_len() - 1) ->> 'cents')::bigint, 123400::bigint);
select test.eq('a hire in the middle of the month: the days employed', (app.pay_salary_period(test.id('prx_new'), test.prx_prev(), test.prx_prev() + test.prx_len() - 1) ->> 'cents')::bigint,
  round(123400 * (test.prx_len() - 7)::numeric / test.prx_len())::bigint);
select test.eq('an old two-week period keeps monthly x 12 / 26', (app.pay_salary_period(test.id('prx_cs'), test.prx_prev(), test.prx_prev() + 13) ->> 'cents')::bigint, 56954::bigint);
select test.eq('no salary set for the role (Finance): nothing', (app.pay_salary_period(test.id('prx_fin'), test.prx_prev(), test.prx_prev() + test.prx_len() - 1) ->> 'cents')::bigint, 0::bigint);
select test.throws('Finance cannot set a salary', format($$select test.prx_do('prx_fin', 'payroll_salary_set', %L)$$, jsonb_build_object('staff', test.id('prx_fin'), 'monthly_cents', 50000, 'reason', 'raise')), 'Admin');
select test.throws('a salary change needs its reason', format($$select test.prx_do('prx_admin', 'payroll_salary_set', %L)$$, jsonb_build_object('staff', test.id('prx_fin'), 'monthly_cents', 345600)), 'why');
select test.eq('an Admin sets a person''s own salary (Finance 3456.00)', (test.prx_do('prx_admin', 'payroll_salary_set', jsonb_build_object('staff', test.id('prx_fin'), 'monthly_cents', 345600, 'reason', 'hired at this rate')) ->> 'monthly_cents')::integer, 345600);

-- ================================================================ 2. Finance prepares
select test.throws('customer service cannot start the payroll', format($$select test.prx_do('prx_cs', 'field_pay_run_start', %L)$$, jsonb_build_object('date', test.prx_prev())), 'Finance or an Admin');
create temp table prx_run as select test.prx_do('prx_fin', 'field_pay_run_start', jsonb_build_object('date', test.prx_prev())) as v;
select test.eq('Finance started the run: a draft', (select v ->> 'status' from prx_run), 'draft');
select test.eq('the lines: four salaried people in USD, the field person in CAD with 8 hours',
  (select string_agg(coalesce(u.email, '') || ':' || l.currency || ':' || l.gross_cents, ' ' order by u.email) from field_pay_lines l join users u on u.id = l.staff_id
    where l.run_id = (select (v ->> 'run_id')::uuid from prx_run) and u.email like 'prx\_%'),
  format('prx_ann@example.test:CAD:%s prx_cs@example.test:USD:123400 prx_fin@example.test:USD:345600 prx_fleet@example.test:USD:234500 prx_new@example.test:USD:%s', round(8 * app.fp_rate(test.id('prx_ann')) * 1.04)::bigint,
         round(123400 * (test.prx_len() - 7)::numeric / test.prx_len())::bigint));
select test.eq('the clocked hours are on the salaried line, for the record', (select clock_minutes from field_pay_lines where staff_id = test.id('prx_cs') and run_id = (select (v ->> 'run_id')::uuid from prx_run)), 600);
select test.throws('an adjustment needs its reason', format($$select test.prx_do('prx_fin', 'payroll_adjust', %L)$$, jsonb_build_object('run_id', (select v ->> 'run_id' from prx_run), 'staff', test.id('prx_cs'), 'amount_cents', 2500)), 'reason');
select test.prx_do('prx_fin', 'payroll_adjust', jsonb_build_object('run_id', (select v ->> 'run_id' from prx_run), 'staff', test.id('prx_cs'), 'amount_cents', 2500, 'reason', 'KPI bonus'));
select test.prx_do('prx_fin', 'field_pay_run_refresh', jsonb_build_object('run_id', (select v ->> 'run_id' from prx_run)));
select test.eq('the adjustment stays through a refresh', (select format('%s|%s', adjustment_cents, gross_cents) from field_pay_lines where staff_id = test.id('prx_cs') and run_id = (select (v ->> 'run_id')::uuid from prx_run)), '2500|125900');
select test.throws('Finance cannot approve', format($$select test.prx_do('prx_fin', 'field_pay_run_approve', %L)$$, jsonb_build_object('run_id', (select v ->> 'run_id' from prx_run))), 'Admin');
select test.eq('Finance sends it for approval', test.prx_do('prx_fin', 'payroll_submit', jsonb_build_object('run_id', (select v ->> 'run_id' from prx_run))) ->> 'prepared', 'true');
select test.ok('the Admins are alerted', exists (select 1 from app_events e where e.payload::text like '%payroll_ready%'));
select test.eq('Finance reads the payroll: its lines and totals by currency',
  (select format('%s|%s', (select count(*) from jsonb_array_elements(v -> 'lines') l where l ->> 'name' like 'Prx %'), (select string_agg(t ->> 'currency', ',') from jsonb_array_elements(v -> 'totals') t))
     from (select test.prx_read('prx_fin', 'payroll', jsonb_build_object('date', test.prx_prev())) v) x), '5|CAD,USD');
select test.throws('Fleet cannot read the payroll', $$select test.prx_read('prx_fleet', 'payroll')$$, 'Finance or an Admin');

-- ================================================================ 3. an Admin approves and records the payments
select test.prx_do('prx_admin', 'field_pay_run_approve', jsonb_build_object('run_id', (select v ->> 'run_id' from prx_run)));
select test.eq('approved: every line numbered, nothing paid by itself',
  (select format('%s|%s', bool_and(statement_number is not null), count(*) filter (where status = 'paid')) from field_pay_lines where run_id = (select (v ->> 'run_id')::uuid from prx_run)), 't|0');
select test.throws('adjustments change only on a draft', format($$select test.prx_do('prx_admin', 'payroll_adjust', %L)$$, jsonb_build_object('run_id', (select v ->> 'run_id' from prx_run), 'staff', test.id('prx_cs'), 'amount_cents', 100, 'reason', 'late')), 'draft');
select test.eq('the staff member reads their stub once approved',
  (select format('%s|%s', jsonb_array_length(s -> 'stubs'), s -> 'stubs' -> 0 ->> 'currency') from (select test.prx_read('prx_cs', 'my_pay_stubs') s) x), '1|USD');
select test.eq('another staff member''s stubs are not in theirs', (select count(*) from jsonb_array_elements(test.prx_read('prx_cs', 'my_pay_stubs') -> 'stubs') x where x ->> 'staff_id' <> test.id('prx_cs')::text), 0::bigint);
select test.throws('Finance cannot record payments', format($$select test.prx_do('prx_fin', 'payroll_pay_all', %L)$$, jsonb_build_object('run_id', (select v ->> 'run_id' from prx_run), 'method', 'e_transfer', 'reference', 'BATCH')), 'Admin');
select test.eq('an Admin records every payment at once', (test.prx_do('prx_admin', 'payroll_pay_all', jsonb_build_object('run_id', (select v ->> 'run_id' from prx_run), 'method', 'e_transfer', 'reference', 'BATCH-1')) ->> 'paid')::integer,
  -- a staff member still in the academy (held by app.academy_hours_held) is not paid yet: another file may have left one in this run (REQ-1075)
  (select count(*)::integer from field_pay_lines l where l.run_id = (select (v ->> 'run_id')::uuid from prx_run) and app.academy_hours_held(l.staff_id) is null));
select test.eq('the run is paid, each reference carries the statement number',
  (select format('%s|%s', string_agg(distinct l.status, ','), bool_and(l.reference = 'BATCH-1 ' || l.statement_number))
     from field_pay_lines l where l.run_id = (select (v ->> 'run_id')::uuid from prx_run) and app.academy_hours_held(l.staff_id) is null), 'paid|t');
select test.eq('the pay statement email goes to an office staff member too, with the salary line in US dollars',
  (select (select r.email from app.notification_recipients(e, (select c from notification_catalogue c where c.code = 'staff_pay_statement')) r) || '|' || (x ->> 'gross_total') || '|' || (x -> 'pay_lines' -> 0 ->> 'what' like 'Salary (monthly%')
     from app_events e cross join lateral app.notification_payload('staff_pay_statement', e, '{}') x
    where e.code = 'staff_pay_statement' and e.entity_id = (select id from field_pay_lines where staff_id = test.id('prx_cs') and run_id = (select (v ->> 'run_id')::uuid from prx_run))),
  'prx_cs@example.test|US' || app.fmt_money(125900) || '|true');
select test.ok('the stub''s PDF facts carry the salary and the currency',
  (select (f ->> 'salary_cents')::bigint = 123400 and f ->> 'currency' = 'USD' from (select app.pdf_facts('pay_statement', (select id::text from field_pay_lines where staff_id = test.id('prx_cs') and run_id = (select (v ->> 'run_id')::uuid from prx_run))) f) x));

-- ================================================================ 4. the 10th (REQ-1008): a fixed month, February 2026
update program_settings set payroll_auto_approve = false;  -- the Admin approves here; 5 checks the run that approves itself
-- REQ-1130: the salaried staff clocked time in February (a salary needs clocked time in its month)
insert into staff_clock_entries (user_id, started_at, ended_at, created_by)
select test.id(u), timestamptz '2026-02-05 09:00 America/Toronto', timestamptz '2026-02-05 11:00 America/Toronto', test.id(u)
  from unnest(array['prx_cs', 'prx_fleet', 'prx_fin', 'prx_new']) u;
insert into company_expenses (expense_on, category, description, amount_cents, created_by) values (test.prx_prev() + 3, 'other', 'prx parking paid by Ann', 4200, test.id('prx_admin'));
insert into staff_reimbursements (staff_id, company_expense_id, amount_cents, description, status, decided_by, decided_at)
select test.id('prx_ann'), id, 4200, 'prx parking paid by Ann', 'owed', test.id('prx_admin'), now() from company_expenses where description = 'prx parking paid by Ann';
select test.eq('before the pay day nothing is built', app.payroll_month_tick(timestamptz '2026-03-09 10:00 America/Toronto') ->> 'due', 'false');
create temp table prx_feb as select app.payroll_month_tick(timestamptz '2026-03-10 10:00 America/Toronto') as v;
select app.payroll_month_tick(timestamptz '2026-03-11 10:00 America/Toronto');
select test.eq('on the 10th: February''s run, ready, with one Approve To do',
  (select format('%s|%s|%s|%s', r.period_start, r.period_end, r.prepared_at is not null,
     (select count(*) from tasks t where t.dedupe_key = 'payroll_approve:' || r.id and t.status = 'open'))
     from field_pay_runs r where r.id = (select (v ->> 'run_id')::uuid from prx_feb)), '2026-02-01|2026-02-28|t|1');
select test.eq('the approved reimbursement is on the person''s line', (select reimbursement_cents from field_pay_lines where staff_id = test.id('prx_ann') and run_id = (select (v ->> 'run_id')::uuid from prx_feb)), 4200::bigint);
create temp table prx_feb_ok as select test.prx_do('prx_admin', 'field_pay_run_approve', jsonb_build_object('run_id', (select v ->> 'run_id' from prx_feb))) as a;
select test.eq('approving closes the To do and lists the lines to pay by hand (no bank account on file)',
  (select format('%s|%s|%s', (a ->> 'airwallex')::integer, (a ->> 'by_hand')::integer > 0,
     (select string_agg(t.task_type || ':' || t.status, ',' order by t.task_type) from tasks t where t.related_id = (select (v ->> 'run_id')::uuid from prx_feb)))
     from prx_feb_ok),
  '0|t|payroll_approve:done,payroll_pay_by_hand:open');
select test.throws('a reimbursement on an approved pay line is not paid back by itself',
  format($$select app.reimbursement_paid(test.id('prx_admin'), %L)$$, jsonb_build_object('id', (select id from staff_reimbursements where description = 'prx parking paid by Ann'))), 'payroll');
select test.eq('a later run does not take it again', (select reimbursement_cents from field_pay_lines where staff_id = test.id('prx_ann') and run_id = (select (v ->> 'run_id')::uuid from prx_run)), 0::bigint);
select test.prx_do('prx_admin', 'field_pay_line_paid', jsonb_build_object('line_id', (select id from field_pay_lines where staff_id = test.id('prx_ann') and run_id = (select (v ->> 'run_id')::uuid from prx_feb)),
  'method', 'e_transfer', 'reference', 'ET-FEB'));
select test.eq('paying the line pays the reimbursement back', (select status from staff_reimbursements where description = 'prx parking paid by Ann'), 'paid');

-- ================================================================ 5. REQ-1080: March pays itself, to a bank account nobody verified
update program_settings set payroll_auto_approve = true;
update staff_payout_accounts set is_current = false where user_id = test.id('prx_ann') and is_current;
insert into staff_payout_accounts (user_id, method, account_holder, institution_no, transit_no, account_no, account_last4, is_current)
values (test.id('prx_ann'), 'bank_transfer', 'Prx Ann', '003', '54321', 'v1.cccc.dddd', '5678', true);
insert into company_expenses (expense_on, category, description, amount_cents, created_by) values
  (date '2026-03-12', 'other', 'prx tolls paid by Ann', 1500, test.id('prx_admin')), (date '2026-03-12', 'other', 'prx gas paid by Fleet', 2500, test.id('prx_admin'));
insert into staff_reimbursements (staff_id, company_expense_id, amount_cents, description, status, decided_by, decided_at)
select case when description like '%Ann' then test.id('prx_ann') else test.id('prx_fleet') end, id, amount_cents, description, 'owed', test.id('prx_admin'), now()
  from company_expenses where description in ('prx tolls paid by Ann', 'prx gas paid by Fleet');
update staff_payout_accounts set is_current = false where user_id = test.id('prx_fleet') and is_current;
insert into staff_payout_accounts (user_id, method, account_holder, email, is_current) values (test.id('prx_fleet'), 'e_transfer', 'Prx Fleet', 'prx_fleet@example.test', true);
create temp table prx_mar as select app.payroll_month_tick(timestamptz '2026-04-10 10:00 America/Toronto') as v;
create temp table prx_fl as select l.id from field_pay_lines l where l.run_id = (select (v ->> 'run_id')::uuid from prx_mar) and l.staff_id = test.id('prx_fleet') and l.currency = 'CAD';
select test.eq('on the 10th the run approves itself and Ann''s line goes to her bank account through Airwallex, no verify step',
  (select format('%s|%s|%s', r.status, (select count(*) from tasks t where t.dedupe_key = 'payroll_approve:' || r.id and t.status = 'open'),
     (select count(*) from payouts q join field_pay_lines l on l.id = q.field_pay_line_id
       where l.run_id = r.id and l.staff_id = test.id('prx_ann') and q.status = 'approved' and q.call_approved_at is not null))
     from field_pay_runs r where r.id = (select (v ->> 'run_id')::uuid from prx_mar)), 'approved|0|1');
select test.eq('no pay by hand for e-Transfer staff: the line waits, one email asks for a bank account (no amount), Ann is not asked',
  (select format('%s|%s|%s|%s', count(*) filter (where o.to_address = 'prx_fleet@example.test'), count(*) filter (where o.to_address = 'prx_ann@example.test'),
     bool_and(not (o.payload ? 'payout_amount')),
     (select count(*) from payouts q where q.field_pay_line_id = (select id from prx_fl) and q.call_approved_at is null))
     from notification_outbox o where o.code = 'staff_payout_bank_needed' and o.dedupe_key like '%:' || (select v ->> 'run_id' from prx_mar)), '1|0|t|1');
update staff_payout_accounts set is_current = false where user_id = test.id('prx_fleet') and is_current;
insert into staff_payout_accounts (user_id, method, account_holder, institution_no, transit_no, account_no, account_last4, is_current)
values (test.id('prx_fleet'), 'bank_transfer', 'Prx Fleet', '004', '12345', 'v1.eeee.ffff', '4321', true);
select test.eq('saving a bank account sends the held pay through Airwallex at once',
  (select format('%s|%s', q.status, q.call_approved_at is not null) from payouts q where q.field_pay_line_id = (select id from prx_fl)), 'approved|t');

-- ================================================================ 6. REQ-1114: ended staff still owed money get My pay only
select test.mk_user('prx_gone', 'field');
select app.staff_access_end(test.id('prx_gone'), date '2026-03-20');
insert into company_expenses (expense_on, category, description, amount_cents, created_by) values (date '2026-03-14', 'other', 'prx parking paid by Gone', 900, test.id('prx_admin'));
insert into staff_reimbursements (staff_id, company_expense_id, amount_cents, description, status, decided_by, decided_at)
select test.id('prx_gone'), id, 900, 'prx parking paid by Gone', 'owed', test.id('prx_admin'), now() from company_expenses where description = 'prx parking paid by Gone';
select test.eq('an ended staff member still owed money: My pay only (no staff role), the summary opens',
  format('%s|%s|%s', app.my_roles(test.id('prx_gone')) ->> 'payee_only', coalesce(app.my_roles(test.id('prx_gone')) ->> 'field', 'false'),
    app.door(test.id('prx_gone'), 'aal1', 'ops_read', 'payee_summary') ? 'statements'), 'true|false|t');
select test.throws('My pay opens nothing else: a field read is refused', format($$select app.door(%L, 'aal1', 'field_read', 'today')$$, test.id('prx_gone')));
update staff_reimbursements set status = 'declined', decline_reason = 'prx test: nothing owed' where staff_id = test.id('prx_gone');
select test.eq('once nothing is owed My pay closes by itself', app.my_roles(test.id('prx_gone')) ->> 'payee_only', 'false');
select test.throws('and its door call is refused', format($$select app.door(%L, 'aal1', 'ops_read', 'payee_summary')$$, test.id('prx_gone')), 'Nothing is owed');
-- REQ-1283 (7572): once paid, My pay stays open for the statements for a year, and pay details can no longer be changed
insert into field_pay_runs (period_start, period_end, status) values (date '2019-03-01', date '2019-03-31', 'draft');
insert into field_pay_lines (run_id, staff_id, currency, rate_cents, commission_cents, gross_cents, status, method, paid_on)
select id, test.id('prx_gone'), 'CAD', 2000, 5000, 5000, 'paid', 'bank_transfer', app.today() - 10 from field_pay_runs where period_start = date '2019-03-01';
select test.eq('a person who left and was paid keeps My pay for the statements', format('%s|%s|%s', app.my_roles(test.id('prx_gone')) ->> 'payee_only',
  app.my_roles(test.id('prx_gone')) ->> 'payee_owed', jsonb_array_length(app.door(test.id('prx_gone'), 'aal1', 'ops_read', 'payee_summary') -> 'statements')), 'true|false|1');
select test.throws('but cannot change pay details, nothing being owed', format($$select app.door(%L, 'aal1', 'ops_do', 'payee_pay_details_save', '{}')$$, test.id('prx_gone')), 'Nothing is owed');
update field_pay_lines set paid_on = (app.today() - interval '13 months')::date where staff_id = test.id('prx_gone');
select test.eq('a year after the last payment it closes', app.my_roles(test.id('prx_gone')) ->> 'payee_only', 'false');
delete from field_pay_lines where staff_id = test.id('prx_gone');
delete from field_pay_runs where period_start = date '2019-03-01';
-- REQ-1272 (8014): suspended for days away, and still owed money: one page, without a session, to add a bank account
select test.mk_user('prx_susp', 'field');
update staff_profiles set functions = array['field'], is_active = true, onboarding_exempt = true, inactive_locked_at = now(), lock_reason = 'inactivity' where user_id = test.id('prx_susp');
create function test.prx_save(p_method text, p_transit text default '12345') returns jsonb language sql as $$
  select public.server_suspended_pay_save(test.id('prx_susp'), jsonb_build_object('method', p_method, 'account_holder', 'Prx Susp', 'institution_no', '004', 'transit_no', p_transit,
    'email', 'prx@example.test', 'account_no', 'v1.a.b', 'account_last4', '4321')) $$;
select test.eq('suspended and nothing owed: no page', public.server_suspended_pay(test.id('prx_susp')), null::jsonb);
select test.throws('and nothing is saved', $$select test.prx_save('bank_transfer')$$, 'Nothing is owed');
insert into staff_reimbursements (staff_id, company_expense_id, amount_cents, description, status, decided_by, decided_at)
select test.id('prx_susp'), id, 900, 'prx parking paid by Susp', 'owed', test.id('prx_admin'), now() from company_expenses where description = 'prx parking paid by Gone';
select test.eq('suspended and owed: the page opens, and the website asks for the bank account', format('%s|%s', public.server_suspended_pay(test.id('prx_susp')) ->> 'can_save',
  (select string_agg((x ->> 'key') || ' ' || (x ->> 'path'), ',') from jsonb_array_elements(app.staff_details_missing(test.id('prx_susp'))) x)), 'true|bank /suspended-pay');
select test.throws('no work page opens', format($$select app.door(%L, 'aal1', 'field_read', 'today')$$, test.id('prx_susp')), 'locked for inactivity');
select test.throws('nor the pay details of the staff profile', format($$select app.door(%L, 'aal1', 'field_do', 'my_pay_details_save', '{}')$$, test.id('prx_susp')), 'locked for inactivity');
update program_settings set require_staff_two_step = true;
select test.eq('closed while staff need a second step', public.server_suspended_pay(test.id('prx_susp')), null::jsonb);
update program_settings set require_staff_two_step = false;
select test.throws('only a bank account is taken', $$select test.prx_save('paypal')$$, 'Canadian bank account');
select test.throws('with its transit number', $$select test.prx_save('bank_transfer', '')$$, 'Canadian bank account');
select test.eq('the bank account is saved', test.prx_save('bank_transfer') ->> 'can_save', 'false');
select test.ok('and the Admins are alerted', exists (select 1 from app_events e where e.payload ->> 'rule' = 'staff_request' and e.payload ->> 'alert_title' = 'Pay details to verify: ' || (select coalesce(full_name, email) from users where id = test.id('prx_susp'))));
select test.throws('an account on file is not changed while suspended', $$select test.prx_save('bank_transfer')$$, 'Nothing is missing');
select test.eq('and nothing more is asked', app.staff_details_missing(test.id('prx_susp')), '[]'::jsonb);
-- REQ-1566 (8029): while suspended no staff role holds, for field and office people; an Admin's Unlock brings each back
select test.mk_user('prx_susv', 'va', 'cs');
update staff_profiles set functions = array['cs', 'finance', 'sales'], is_active = true, onboarding_exempt = true, inactive_locked_at = now(), lock_reason = 'inactivity' where user_id = test.id('prx_susv');
create function test.prx_roles() returns text language plpgsql as $$
declare f uuid := test.id('prx_susp'); v uuid := test.id('prx_susv'); r jsonb := public.my_roles(v); o text; n text;
begin
  perform test.login(f); o := format('%s%s', app.is_field(), app.is_staff());
  perform test.login(v); n := format('%s%s', app.va_has('finance'), app.is_staff());
  perform test.logout();
  return concat_ws('|', o, n, app.user_is_field(f), app.user_is_staff(v), app.user_va_has(v, 'cs'), coalesce(app.booking_file_actor(v, null), 'none'), public.my_roles(f) ->> 'field', coalesce(r ->> 'va', '-'), r ->> 'va_functions', r ->> 'staff');
end $$;
create function test.prx_rings() returns jsonb language sql as $$ select public.server_voice_presence(test.id('prx_susv'), '{"online": true}') $$;
select test.eq('suspended: no staff role holds', test.prx_roles(), 'ff|ff|f|f|f|none|false|-|[]|false');
select test.eq('the answer still says why', public.my_roles(test.id('prx_susv')) ->> 'inactive_locked', 'true');
select test.throws('and no calls in the browser', 'select test.prx_rings()', 'Sign in as staff first');
select test.eq('no calendar link, no live signals of the staff screens', format('%s|%s', app.shift_feed_scopes(test.id('prx_susv')), public.server_live_topics(test.id('prx_susv'), array['staff:tasks', 'staff:bookings'])), '{}|{}');
select test.ok('what they sold still counts for commission', app.sales_credit_ok(test.id('prx_susv')));
select test.ok('the extension is kept', app.voice_staff_ok(test.id('prx_susv')));
select app.staff_unlock(test.id('prx_admin'), jsonb_build_object('user_id', test.id(u))) from unnest(array['prx_susp', 'prx_susv']) u;
select test.eq('access given back: everything as before', test.prx_roles(), 'tf|tt|t|t|t|staff|true|cs|["cs", "finance", "sales"]|true');
select test.eq('the calendar link and the signals too', format('%s|%s', app.shift_feed_scopes(test.id('prx_susv')), public.server_live_topics(test.id('prx_susv'), array['staff:tasks']) ? 'staff:tasks'), '{mine}|t');
select test.ok('calls in the browser too', (test.prx_rings() ->> 'ok')::boolean);
update staff_profiles set inactive_locked_at = now(), lock_reason = 'inactivity' where user_id = test.id('prx_susp');
select app.staff_access_end(test.id('prx_susp'), date '2026-03-20');
select test.ok('access ended after the suspension, still owed: the same page', public.server_suspended_pay(test.id('prx_susp')) is not null);
update staff_profiles set inactive_locked_at = null where user_id = test.id('prx_susp');
select test.eq('not suspended: not this page', public.server_suspended_pay(test.id('prx_susp')), null::jsonb);
delete from staff_reimbursements where staff_id = test.id('prx_susp');

-- ================================================================ 7. REQ-1130 and REQ-1114 (6685): no salary without a signed agreement and clocked time;
-- someone who left is never held by the academy; a VA with the Field function is paid their field hours
select test.mk_user('prx_nosign', 'va', 'cs');
select test.mk_user('prx_noclock', 'va', 'cs');
update staff_profiles set functions = array['cs'], started_on = test.prx_prev() where user_id in (test.id('prx_nosign'), test.id('prx_noclock'));
update staff_profiles set onboarding_exempt = true where user_id = test.id('prx_noclock');
update staff_profiles set onboarding_exempt = false where user_id = test.id('prx_nosign');  -- never signed (test users start exempt)
insert into staff_clock_entries (user_id, started_at, ended_at, created_by)
values (test.id('prx_nosign'), app.local_midnight(test.prx_prev() + 3) + interval '9 hours', app.local_midnight(test.prx_prev() + 3) + interval '12 hours', test.id('prx_nosign'));
select test.eq('no signed agreement, or no clocked time: no salary at all',
  format('%s|%s', app.pay_salary_period(test.id('prx_nosign'), test.prx_prev(), test.prx_prev() + test.prx_len() - 1) ->> 'cents',
                  app.pay_salary_period(test.id('prx_noclock'), test.prx_prev(), test.prx_prev() + test.prx_len() - 1) ->> 'cents'), '0|0');
select test.mk_user('prx_left', 'va', 'sales');
update staff_profiles set functions = array['field', 'sales'], onboarding_exempt = false where user_id = test.id('prx_left');
select test.prx_do('prx_admin', 'field_shift_add', jsonb_build_object('staff', test.id('prx_left'), 'started_at', app.local_midnight((test.prx_prev() - interval '1 month')::date + 4) + interval '9 hours',
  'ended_at', app.local_midnight((test.prx_prev() - interval '1 month')::date + 4) + interval '13 hours'));
select test.eq('a VA with the Field function and field shifts is paid hours (no salary)',
  app.payroll_pays_hours(test.id('prx_left'), 'va', (test.prx_prev() - interval '1 month')::date, test.prx_prev() - 1), true);
select test.ok('while working, the academy holds their pay', app.academy_pay_hold(test.id('prx_left')) is not null);
select app.staff_access_end(test.id('prx_left'), test.prx_prev() + 20);
select test.ok('once they left, nothing is held for the academy', app.academy_pay_hold(test.id('prx_left')) is null);

-- ================================================================ 8. REQ-1258 (7349): employees are paid net of CPP, EI and income tax, with 4% vacation pay
-- the CRA's own monthly tables (T4032-ON 2026, claim code 1): $1,998 and $3,992 a month, federal $51.40 and $309.55, Ontario $47.80 and $170.65
select test.ok('the formula gives the CRA table''s tax, to the rounding of its pay ranges',
  (select bool_and(abs((f ->> 'fed')::bigint - x.fed) <= 10 and abs((f ->> 'on')::bigint - x.prov) <= 10 and (f ->> 'cpp')::bigint = x.cpp and (f ->> 'ei')::bigint = x.ei)
     from (values (1998.00, 5140, 4780, 10153, 3257), (4005.00, 31120, 17065, 22094, 6528)) x(pay, fed, prov, cpp, ei)
     cross join lateral app.payroll_formula((select rates from payroll_tax_rates where tax_year = 2026), x.pay, 0, 0, 0, 0) f));
select test.eq('at the yearly ceilings: the rest of CPP and EI only, then CPP2',
  (select format('%s|%s|%s', f ->> 'cpp', f ->> 'ei', f ->> 'cpp2') from app.payroll_formula((select rates from payroll_tax_rates where tax_year = 2026), 8000, 70000, 4100, 0, 1100) f), '13045|2307|13600');
select test.eq('no pay, no deductions; under the CPP exemption: EI only',
  (select format('%s|%s', app.payroll_formula(rates, 0, 0, 0, 0, 0) ->> 'ei', app.payroll_formula(rates, 290, 0, 0, 0, 0) - 'ei') from payroll_tax_rates where tax_year = 2026),
  '0|{"on": 0, "cpp": 0, "fed": 0, "cpp2": 0}');
create temp table prx_al as select l.* from field_pay_lines l where l.run_id = (select (v ->> 'run_id')::uuid from prx_run) and l.staff_id = test.id('prx_ann');
select test.ok('an employee''s line: vacation pay in the gross, EI taken off, the net is the rest, the employer''s share kept',
  (select employee and vacation_cents = round(wage_cents * 0.04) and gross_cents = wage_cents + vacation_cents and ei_cents > 0 and net_cents = gross_cents - deductions_cents
          and employer_ei_cents = round(ei_cents * 1.4) and employer_cpp_cents = cpp_cents + cpp2_cents from prx_al));
select test.eq('overseas office staff stay contractors: nothing taken off', (select format('%s|%s|%s', bool_or(employee), sum(deductions_cents), bool_and(net_cents = gross_cents)) from field_pay_lines
  where run_id = (select (v ->> 'run_id')::uuid from prx_run) and staff_id in (test.id('prx_cs'), test.id('prx_fleet'), test.id('prx_fin'))), 'f|0|t');
select test.eq('a reimbursement is never taxed (February: only a reimbursement)', (select format('%s|%s|%s', taxable_cents, deductions_cents, net_cents) from field_pay_lines
  where staff_id = test.id('prx_ann') and run_id = (select (v ->> 'run_id')::uuid from prx_feb)), '0|0|4200');
select test.eq('the paid line is a company expense: wages, vacation pay and the employer''s share',
  (select e.amount_cents from company_expenses e where e.category = 'staff' and e.staff_user_id = test.id('prx_ann') and e.description like 'Payroll ' || (select statement_number from prx_al) || ':%'),
  (select gross_cents + employer_cpp_cents + employer_ei_cents from prx_al));
select test.ok('the pay statement email: the amount paid is the net, with the deductions listed',
  (select x ->> 'gross_total' = app.fmt_money(l.net_cents) and x -> 'pay_lines' @> '[{"what": "EI"}]' and x -> 'pay_lines' @> jsonb_build_array(jsonb_build_object('what', 'Net pay', 'amount', app.fmt_money(l.net_cents)))
     from prx_al l join app_events e on e.code = 'staff_pay_statement' and e.entity_id = l.id cross join lateral app.notification_payload('staff_pay_statement', e, '{}') x limit 1));
select test.ok('the PDF facts and the Payroll page carry net and deductions',
  (select (f ->> 'net_cents')::bigint = l.net_cents and (f #>> '{deductions,ei_cents}')::bigint = l.ei_cents from prx_al l cross join lateral app.pdf_facts('pay_statement', l.id::text) f)
  and (select (t ->> 'cra_cents')::bigint > 0 and (t ->> 'net_cents')::bigint < (t ->> 'gross_cents')::bigint
         from jsonb_array_elements(test.prx_read('prx_admin', 'payroll', jsonb_build_object('date', test.prx_prev())) -> 'totals') t where t ->> 'currency' = 'CAD'));
-- an approved line nobody has sent: the payout is the net, a changed line is built again, a claimed one is left alone
select test.mk_user('prx_unsent', 'field');
insert into staff_payout_accounts (user_id, method, account_holder, institution_no, transit_no, account_no, account_last4, is_current)
values (test.id('prx_unsent'), 'bank_transfer', 'Prx Unsent', '003', '54321', 'v1.gggg.hhhh', '8765', true);
insert into field_pay_lines (run_id, staff_id, rate_cents, wage_cents, gross_cents, currency, statement_number)
values ((select (v ->> 'run_id')::uuid from prx_mar), test.id('prx_unsent'), 2000, 200000, 200000, 'CAD', 'PS-PRX-1');
select app.payout_run_build(test.id('prx_admin'));
select app.payroll_release_held();
create temp table prx_q as select q.* from payouts q where q.staff_user_id = test.id('prx_unsent');
select test.ok('the payout is the net pay and is approved by itself (automatic pay stays on)',
  (select q.amount_cents = l.net_cents and l.net_cents < 200000 and l.gross_cents = 208000 and q.call_approved_at is not null from prx_q q join field_pay_lines l on l.id = q.field_pay_line_id));
update field_pay_lines set wage_cents = 100000 where staff_id = test.id('prx_unsent');
update payout_sources set amount_cents = amount_cents - 100 where payout_id = (select id from prx_q);  -- as on the live run of November: the parts do not add up to the payout
select app.payroll_lines_refresh(true);
select app.payroll_release_held();
select test.eq('a line that changed is built again: the old payout cancelled, a new one for the new net, approved by itself',
  (select string_agg(q.status || ':' || (q.amount_cents = l.net_cents), ',' order by q.created_at, q.status desc) from payouts q join field_pay_lines l on l.id = q.field_pay_line_id where q.staff_user_id = test.id('prx_unsent')),
  'cancelled:false,approved:true');
select test.eq('built again with nothing changed: the same payout stays', (select app.payroll_lines_refresh(true) > 0 and (select count(*) from payouts q where q.staff_user_id = test.id('prx_unsent')) = 2), true);
-- a commission that changed after the run was approved: never sent, taken off the line until it is approved again
insert into staff_commissions (id, booking_id, staff_id, kind, month, base_cents, rate_bps, amount_cents, status, approved_at, approved_by, referral_partner_id)
select test.id('prx_com'), (select id from bookings limit 1), test.id('prx_unsent'), 'partner_sourced', date_trunc('month', app.today())::date, 50000, 1000, 5000, 'approved', now(), test.id('prx_admin'),
  (select id from referral_partners limit 1);
select app.payroll_lines_refresh(true);
select app.payroll_release_held();
select test.eq('a commission approved since joins the unsent line', (select commission_cents from field_pay_lines where staff_id = test.id('prx_unsent')), 5000::bigint);
update staff_commissions set status = 'pending_approval', amount_cents = 6000 where id = test.id('prx_com');
select test.ok('a changed commission stops the transfer',
  (select public.server_payout_claim(q.id) ->> 'reason' like '%commission on the pay line changed%' from payouts q where q.staff_user_id = test.id('prx_unsent') and q.status = 'approved'));
select app.payroll_release_held();
select test.eq('and comes off the line; the rest is paid by itself', (select format('%s|%s|%s', l.commission_cents, cardinality(l.commission_ids), q.amount_cents = l.net_cents)
  from field_pay_lines l join payouts q on q.field_pay_line_id = l.id and q.status = 'approved' where l.staff_id = test.id('prx_unsent')), '0|0|t');
-- what is paid later (the sheet): an earned commission has a payday, one still accruing has a reason and none, one on an approved line is not listed twice
create function test.prx_later() returns text language sql as $$
  select coalesce((select format('%s|%s|%s', r ->> 'total_cents', r ->> 'due_next_cents', r #>> '{items,0,pay_on}') from jsonb_array_elements(app.staff_due_later_rows()) r where r ->> 'staff_id' = test.id('prx_unsent')::text), 'none') $$;
select test.eq('a commission waiting for approval is due on the next payday', test.prx_later(), '6000|6000|' ||
  (case when extract(day from app.today()) < 10 then date_trunc('month', app.today())::date else (date_trunc('month', app.today()) + interval '1 month')::date end + 9));
update staff_commissions set status = 'accruing' where id = test.id('prx_com');
select test.eq('one not earned yet has no payday', test.prx_later(), '6000|0|');
update staff_commissions set status = 'approved' where id = test.id('prx_com');
select app.payroll_lines_refresh(true);
select test.eq('one on the approved line is not listed again', test.prx_later(), 'none');
-- 7370: an academy hold keeps an approved commission off the line and the list says so; an Admin's decision puts it on the held run
update staff_commissions set status = 'pending_approval' where id = test.id('prx_com');
select app.payroll_lines_refresh(true);
update staff_commissions set status = 'approved' where id = test.id('prx_com');
create temp table prx_ex as select onboarding_exempt from staff_profiles where user_id = test.id('prx_unsent');
update staff_profiles set onboarding_exempt = false where user_id = test.id('prx_unsent');
select app.payroll_lines_refresh(true);
select test.eq('held by the academy: off the line, no payday promised', (select l.commission_cents || '|' || test.prx_later() || '|' || (app.academy_pay_hold(l.staff_id) is not null) from field_pay_lines l where l.staff_id = test.id('prx_unsent')), '0|6000|0||true');
-- 7371: the share of an insurer's cheque is never held by the academy; the same person's other commissions are
create temp table prx_bill as select b.id, b.bill_to, b.insurer_id from bookings b join staff_commissions c on c.booking_id = b.id where c.id = test.id('prx_com');
set session_replication_role = replica;
update bookings set bill_to = 'insurer', insurer_id = coalesce(insurer_id, gen_random_uuid()) where id = (select id from prx_bill);
set session_replication_role = origin;
select test.eq('an insurer cheque''s share is paid while the academy is open', (app.fp_commissions(test.id('prx_unsent'), app.today()) ->> 'cents') || '|' || (test.prx_later() like '6000|6000|20%'), '6000|true');
set session_replication_role = replica;
update bookings b set bill_to = p.bill_to, insurer_id = p.insurer_id from prx_bill p where b.id = p.id;
set session_replication_role = origin;
select test.eq('any other commission still waits for it', app.fp_commissions(test.id('prx_unsent'), app.today()) ->> 'cents', '0');
select test.eq('a run that is not held takes no late commission', app.pay_line_add_commissions((select id from field_pay_lines where staff_id = test.id('prx_unsent')), array[test.id('prx_com')]), 0);
create temp table prx_held as select id, payouts_held_at from field_pay_runs where id = (select run_id from field_pay_lines where staff_id = test.id('prx_unsent'));
update field_pay_runs set payouts_held_at = now() where id = (select id from prx_held);
select test.eq('an Admin''s decision adds it once', app.pay_line_add_commissions((select id from field_pay_lines where staff_id = test.id('prx_unsent')), array[test.id('prx_com')]) || '|' ||
  app.pay_line_add_commissions((select id from field_pay_lines where staff_id = test.id('prx_unsent')), array[test.id('prx_com')]), '1|0');
select test.eq('the payout follows the new net and still waits for approval', (select format('%s|%s|%s', l.commission_cents, q.amount_cents = l.net_cents, q.status)
  from field_pay_lines l join payouts q on q.field_pay_line_id = l.id and q.status <> 'cancelled' where l.staff_id = test.id('prx_unsent')), '6000|t|pending_approval');
update field_pay_runs set payouts_held_at = (select payouts_held_at from prx_held) where id = (select id from prx_held);
update staff_profiles set onboarding_exempt = (select onboarding_exempt from prx_ex) where user_id = test.id('prx_unsent');
update staff_commissions set status = 'pending_approval' where id = test.id('prx_com');
select app.payroll_release_held();
-- held until an Admin approves the payout page (the owner Dec 21): nothing is handed to Airwallex or approved by itself, whoever approved it
update field_pay_runs set payouts_held_at = now() where id = (select (v ->> 'run_id')::uuid from prx_mar);
select test.eq('a held run: an approved payout is refused, and the page says it waits for an Admin',
  (select format('%s|%s', public.server_payout_claim(q.id) ->> 'reason', r ->> 'waiting_on') from payouts q, jsonb_array_elements(app.staff_payout_rows()) r
    where q.staff_user_id = test.id('prx_unsent') and q.status = 'approved' and r ->> 'staff_id' = test.id('prx_unsent')::text), 'Held until an Admin approves the payout page|admin_approval');
update field_pay_lines set wage_cents = 110000, reimbursement_cents = 4200 where staff_id = test.id('prx_unsent');
select app.payroll_lines_refresh(true);
select app.payroll_release_held();
select test.eq('built again while held: it stays waiting for approval', (select string_agg(q.status, ',') from payouts q where q.staff_user_id = test.id('prx_unsent') and q.status <> 'cancelled'), 'pending_approval');
select test.ok('every row of the payout page: net is pay less deductions plus what is paid back, and is the payout it will send',
  (select count(*) > 0 and bool_and((r ->> 'net_cents')::bigint = (r ->> 'pay_cents')::bigint - (r ->> 'deductions_cents')::bigint + (r ->> 'reimbursement_cents')::bigint)
          and bool_and((r ->> 'payout_cents')::bigint = (r ->> 'net_cents')::bigint) filter (where r ->> 'staff_id' = test.id('prx_unsent')::text) from jsonb_array_elements(app.staff_payout_rows()) r));
-- an expense typed before the check, its HST the whole amount: an Admin settles it before the run is released
insert into field_spends (id, staff_id, kind, spent_on, description, amount_cents, hst_cents, paid_with) values (test.id('prx_hst'), test.id('prx_unsent'), 'gas', app.today(), 'Prx full tank', 2100, 100, 'own');
update staff_reimbursements set status = 'owed', amount_cents = 4200, decided_at = now() where field_spend_id = test.id('prx_hst');
set session_replication_role = replica;
update field_spends set hst_cents = 2100 where id = test.id('prx_hst');
set session_replication_role = origin;
update field_pay_lines set reimbursement_ids = array(select id from staff_reimbursements where field_spend_id = test.id('prx_hst')) where staff_id = test.id('prx_unsent');
select test.eq('the page shows both amounts and waits', (select format('%s|%s|%s', r ->> 'waiting_on', r #>> '{expense_checks,0,owed_now_cents}', r #>> '{expense_checks,0,corrected_cents}')
  from jsonb_array_elements(app.staff_payout_rows()) r where r ->> 'staff_id' = test.id('prx_unsent')::text), 'expense_check|4200|2100');
select test.throws('the run is not released before it is settled', format('select app.staff_payouts_release(%L)', test.id('prx_admin')), 'Settle the expenses');
select test.throws('only an Admin settles it', format('select app.staff_expense_settle(%L, %L, true)', test.id('prx_unsent'), (select id from staff_reimbursements where field_spend_id = test.id('prx_hst'))), 'Only an Admin');
create temp table prx_net as select net_cents from field_pay_lines where staff_id = test.id('prx_unsent');
select app.staff_expense_settle(test.id('prx_admin'), (select id from staff_reimbursements where field_spend_id = test.id('prx_hst')), true);
select test.eq('settled: owed once, the net and the payout follow',
  (select format('%s|%s|%s|%s', r ->> 'waiting_on', r ->> 'reimbursement_cents', (r ->> 'net_cents')::bigint - (select net_cents from prx_net), (r ->> 'payout_cents') = (r ->> 'net_cents'))
     from jsonb_array_elements(app.staff_payout_rows()) r where r ->> 'staff_id' = test.id('prx_unsent')::text), 'admin_approval|2100|-2100|t');
select test.throws('only an Admin releases staff pay', format('select app.staff_payouts_release(%L)', test.id('prx_unsent')), 'Only an Admin');
select app.staff_payouts_release(test.id('prx_admin'));
select test.eq('released by the Admin: approved, and the claim takes it', (select format('%s|%s', q.status, public.server_payout_claim(q.id) ->> 'ok') from payouts q where q.staff_user_id = test.id('prx_unsent') and q.status <> 'cancelled'), 'approved|true');
select test.throws('an expense whose HST box holds the whole amount is refused (it was paid back twice)',
  format($$insert into field_spends (staff_id, kind, spent_on, description, amount_cents, hst_cents, paid_with) select %L, 'gas', app.today(), 'Prx gas', 6000, 6000, 'own'$$, test.id('prx_unsent')), 'HST is more than 13');
select app.payroll_lines_refresh(true);
select test.eq('a payout Airwallex already has is never touched', (select count(*) from payouts q where q.staff_user_id = test.id('prx_unsent')), 10::bigint);
-- the CRA calendar
update staff_profiles set ended_on = app.today() - 3 where user_id = test.id('prx_unsent');
update field_pay_lines set paid_on = (date_trunc('month', app.today()) - interval '1 day')::date where id = (select id from prx_al);
select app.payroll_upkeep(app.today());
select app.payroll_upkeep(app.today());
select test.eq('the Admins get one To do each: open the CRA account, remit last month, a Record of Employment for the one who left',
  (select string_agg(t.task_type || ':' || t.queue, ',' order by t.task_type) from tasks t
    where t.dedupe_key in ('payroll_cra_account', 'payroll_cra_remit:' || (date_trunc('month', app.today()) - interval '1 month')::date, 'payroll_roe:' || test.id('prx_unsent') || ':' || (app.today() - 3))),
  'payroll_cra_account:admin,payroll_cra_remit:admin,payroll_roe:admin');
select test.mk_user('prx_shop', 'va', 'sales');
update staff_profiles set functions = array['sales'], sales_work_mode = 'in_person' where user_id = test.id('prx_shop');
select app.payroll_upkeep(app.today());
select test.eq('in-person Sales staff are employees too: asked for their SIN on Profile; remote Sales are not employees',
  (select format('%s|%s|%s', app.pays_as_employee(test.id('prx_shop')), t.assigned_to = test.id('prx_shop'), t.detail like 'Profile > Pay details%') from tasks t where t.dedupe_key = 'field_pay_details:' || test.id('prx_shop'))
  || '|' || app.pays_as_employee(test.id('prx_nosign')), 't|t|t|false');

-- ================================================================ 9. REQ-1272 (7374): a commission that meets the rules needs nobody
select test.mk_user('prx_late', 'va', 'sales');
update staff_profiles set functions = array['sales'], sales_work_mode = 'in_person', onboarding_exempt = true where user_id = test.id('prx_late');
create temp table prx_bk as select b.id, row_number() over (order by b.booking_number) as k from bookings b
 where b.status in ('returned', 'closed') and app.booking_paid_in_full(b.id) and not exists (select 1 from disputes d where d.booking_id = b.id) order by b.booking_number limit 2;
insert into staff_commissions (id, booking_id, staff_id, kind, scheme, month, base_cents, rate_bps, amount_cents, status, earned_at)
select test.id('prx_c' || k), id, test.id('prx_late'), 'commission', 'sales_tier', case k when 1 then (select period_start from field_pay_runs where id = (select (v ->> 'run_id')::uuid from prx_mar)) else app.month_start(app.today()) end,
       50000, 1000, 5000, 'pending_approval', now() from prx_bk;
update program_settings set payroll_auto_approve = false;
select test.eq('automatic pay off: an Admin approves', app.commissions_auto_approve(), 0);
update program_settings set payroll_auto_approve = true;
select app.commissions_auto_approve();
select test.eq('returned and paid in full: approved by the site; the month still running: not yet', (select string_agg(status, ',' order by id = test.id('prx_c2')) from staff_commissions where staff_id = test.id('prx_late')), 'approved,pending_approval');
create temp table prx_h9 as select id, payouts_held_at from field_pay_runs;
update field_pay_runs set payouts_held_at = now() where id = (select (v ->> 'run_id')::uuid from prx_mar);
select app.payroll_late_commissions();
select app.payroll_late_commissions();
select test.eq('it joins the held run on a line of its own, once, with a payout for the net that waits', (select format('%s|%s|%s|%s', count(*), max(l.commission_cents), bool_and(q.amount_cents = l.net_cents and l.vacation_cents = 200), max(q.status))
  from field_pay_lines l left join payouts q on q.field_pay_line_id = l.id and q.status <> 'cancelled' where l.staff_id = test.id('prx_late')), '1|5000|t|pending_approval');
update field_pay_runs r set payouts_held_at = h.payouts_held_at from prx_h9 h where h.id = r.id and r.payouts_held_at is distinct from h.payouts_held_at;
select test.eq('...and the site says why', (select app.commission_pay_problem(c.id) is not null from staff_commissions c where c.id = test.id('prx_c2')), true);

-- ================================================================ 10. REQ-1272 (7375): the run checks itself, line by line
-- May 2026: Over's expense changes before the pay is sent, Open never clocked out, Good is fine
select test.mk_user(x, 'field') from unnest(array['prx_good', 'prx_over', 'prx_open']) x;
update staff_profiles set onboarding_exempt = true where user_id in (test.id('prx_good'), test.id('prx_over'), test.id('prx_open'));
insert into staff_payout_accounts (user_id, method, account_holder, institution_no, transit_no, account_no, account_last4, is_current)
select test.id(x), 'bank_transfer', x, '003', '54321', 'v1.cccc.dddd', '5678', true from unnest(array['prx_good']) x;
insert into company_expenses (expense_on, category, description, amount_cents, created_by) values (date '2026-05-05', 'other', 'prx parking paid by Over', 1500, test.id('prx_admin'));
insert into staff_reimbursements (staff_id, company_expense_id, amount_cents, description, status, decided_by, decided_at)
select test.id('prx_over'), id, 1500, description, 'owed', test.id('prx_admin'), now() from company_expenses where description = 'prx parking paid by Over';
insert into field_shifts (staff_id, started_at, ended_at) values
  (test.id('prx_good'), timestamptz '2026-05-05 10:00 America/Toronto', timestamptz '2026-05-05 14:00 America/Toronto'),
  (test.id('prx_over'), timestamptz '2026-05-05 10:00 America/Toronto', timestamptz '2026-05-05 14:00 America/Toronto'),
  (test.id('prx_open'), timestamptz '2026-05-06 10:00 America/Toronto', timestamptz '2026-05-06 12:00 America/Toronto'),
  (test.id('prx_open'), timestamptz '2026-05-07 10:00 America/Toronto', null);
create temp table prx_may as select app.payroll_month_tick(timestamptz '2026-06-10 10:00 America/Toronto') as v;
update staff_reimbursements set amount_cents = 1400 where description = 'prx parking paid by Over';
insert into staff_payout_accounts (user_id, method, account_holder, institution_no, transit_no, account_no, account_last4, is_current)
values (test.id('prx_over'), 'bank_transfer', 'prx_over', '003', '54321', 'v1.cccc.dddd', '5678', true);
select app.payroll_upkeep(app.today());
create function test.prx_may_line(p text) returns text language sql as $$
  select coalesce((select format('%s|%s', q.status, q.call_approved_at is not null) from field_pay_lines l left join payouts q on q.field_pay_line_id = l.id and q.status <> 'cancelled'
    where l.run_id = (select (v ->> 'run_id')::uuid from prx_may) and l.staff_id = test.id(p)), 'no line') $$;
select test.eq('the run approves itself with someone still clocked in: the good line is sent, the bad one is held, the open shift waits alone',
  format('%s / %s / %s / %s', (select v ->> 'approved' from prx_may), test.prx_may_line('prx_good'), test.prx_may_line('prx_over'), test.prx_may_line('prx_open')),
  'true / approved|t / pending_approval|f / no line');
select test.eq('one To do for each held person, none to approve the run', (select string_agg(t.task_type, ',' order by t.task_type) from tasks t
   where t.status = 'open' and (t.related_id = (select (v ->> 'run_id')::uuid from prx_may) or t.related_id in (select l.id from field_pay_lines l where l.staff_id = test.id('prx_over')))
     and t.task_type in ('payroll_approve', 'pay_line_check', 'payroll_open_shift')), 'pay_line_check,payroll_open_shift');
update staff_reimbursements set amount_cents = 1500 where description = 'prx parking paid by Over';
update field_shifts set ended_at = timestamptz '2026-05-07 12:00 America/Toronto' where staff_id = test.id('prx_open') and ended_at is null;
select app.payroll_upkeep(app.today());
select app.payroll_upkeep(app.today());
select test.eq('once both are fixed the next daily job pays them: hours of both days, no To do left, nothing twice',
  format('%s / %s / %s / %s', test.prx_may_line('prx_over'), test.prx_may_line('prx_open'), (select l.minutes_total from field_pay_lines l where l.staff_id = test.id('prx_open')),
    (select count(*) from tasks t where t.status = 'open' and (t.dedupe_key like 'payroll_open_shift:' || test.id('prx_open') || ':%' or t.related_id in (select l.id from field_pay_lines l where l.staff_id = test.id('prx_over'))))), 'approved|t / pending_approval|f / 240 / 0');

-- REQ-1283 (7402): each person's list opens their own statement's PDF, and nobody else's
select test.eq('a pay statement in the list opens for its person only (My pay and Pay stubs)',
  (select format('%s|%s|%s|%s', a.id = b.id, app.file_access(test.id('prx_over'), 'pay_statement', a.id), app.file_access(test.id('prx_good'), 'pay_statement', a.id), app.pdf_facts('pay_statement', a.id, test.id('prx_over')) is not null)
     from (select app.staff_payee_summary(test.id('prx_over')) #>> '{statements,0,id}' as id) a, (select app.my_pay_stubs(test.id('prx_over')) #>> '{stubs,0,id}' as id) b), 't|t|f|t');

-- REQ-1272 (7419): an account saved without its institution or transit number is asked for once, and saving both sends the pay
delete from notification_outbox where dedupe_key like 'staff_payout_bank_needed:' || test.id('prx_open') || ':%';
insert into staff_payout_accounts (user_id, method, account_holder, bank_name, account_no, account_last4, is_current)
values (test.id('prx_open'), 'bank_transfer', 'prx_open', 'RBC', 'v1.eeee.ffff', '4321', true);
select app.payroll_upkeep(app.today());
select app.payroll_upkeep(app.today());
select test.eq('an incomplete bank account: the pay waits, one email asks for it, the portal says it is incomplete',
  format('%s / %s / %s', test.prx_may_line('prx_open'), (select count(*) from notification_outbox where dedupe_key like 'staff_payout_bank_needed:' || test.id('prx_open') || ':%'),
    app.staff_payout_read(test.id('prx_open')) #>> '{current,incomplete}'), 'pending_approval|f / 1 / true');
select test.throws('an employee cannot save a bank account without both numbers', format($$select app.staff_payout_submit(%L, '{"method":"bank_transfer","account_holder":"prx_open","bank_name":"RBC","institution_no":"003","account_no":"v1.a.b","account_last4":"4321"}')$$, test.id('prx_open')), 'transit number');
select app.staff_payout_submit(test.id('prx_open'), '{"method":"bank_transfer","account_holder":"prx_open","bank_name":"RBC","institution_no":"003","transit_no":"12345","account_no":"v1.a.b","account_last4":"4321"}');
select test.eq('with both numbers the pay goes out by itself', test.prx_may_line('prx_open') || ' ' || (app.staff_payout_read(test.id('prx_open')) #>> '{current,incomplete}'), 'approved|t false');

update staff_profiles set home_address = '5-10 Example Rd, Toronto, Ontario', home_postal_code = 'm5v1a1' where user_id = test.id('prx_open');
select test.eq('a staff payout carries the home address Airwallex asks for', (select format('%s|%s|%s|%s', v ->> 'street', v ->> 'city', v ->> 'province', v ->> 'postal_code')
  from (select app.payout_payee(x) as v from payouts x where x.staff_user_id = test.id('prx_open') and x.payee_type = 'field_staff' order by x.created_at desc limit 1) z), '5-10 Example Rd|Toronto|ON|M5V 1A1');

update staff_profiles set home_address = '12 Rizal Ave, Makati, Philippines', home_postal_code = '1200' where user_id = test.id('prx_open');
select test.eq('an address abroad is never sent as a Canadian one', (select concat(v ->> 'street', v ->> 'city', v ->> 'postal_code')
  from (select app.payout_payee(x) as v from payouts x where x.staff_user_id = test.id('prx_open') and x.payee_type = 'field_staff' order by x.created_at desc limit 1) z), '');
select public.server_payout_result((select x.id from payouts x where x.staff_user_id = test.id('prx_open') and x.status = 'approved'), '{"error": "This field is required (field: beneficiary.address.country_code)", "final": true}');
select app.payout_run_build(null);
select app.payroll_upkeep(app.today());
select app.payout_run_build(null);
select app.payroll_upkeep(app.today());
select test.eq('a staff payout Airwallex refused is made again once by the daily jobs, the same amount, approved without a tap',
  (select format('%s|%s|%s', count(*) filter (where x.status = 'failed'), count(*) filter (where x.status = 'approved' and x.call_approved_at is not null), count(distinct x.amount_cents) filter (where x.status in ('failed', 'approved')))
     from payouts x where x.staff_user_id = test.id('prx_open')), '1|1|1');

-- REQ-1383 (7685): the website emails a staff member itself, on a schedule, until nothing is missing on their record
select test.mk_user('prx_det', 'field');
select test.mk_user('prx_far', 'va', 'cs');
select test.mk_user('prx_end', 'field');
select test.mk_user('prx_lock', 'field');
select test.mk_user('prx_hire', 'field');
update staff_profiles set functions = array['field'], created_at = now() - interval '30 days' where user_id in (test.id('prx_det'), test.id('prx_end'), test.id('prx_lock'));
update staff_profiles set functions = array['field'] where user_id = test.id('prx_hire');
update staff_profiles set functions = array['cs'], home_address = '12 Rizal Ave, Makati, Philippines', home_postal_code = '1200', birthday_month = 2, birthday_day = 3, created_at = now() - interval '30 days' where user_id = test.id('prx_far');
update users set phone = '+639171234567' where id = test.id('prx_far');
insert into staff_payout_accounts (user_id, method, account_holder, account_no, account_last4, is_current) values (test.id('prx_far'), 'gcash', 'Prx Far', 'v1.aa.bb', '4567', true);
update staff_profiles set is_active = false where user_id = test.id('prx_end');
update staff_profiles set inactive_locked_at = now() where user_id = test.id('prx_lock');
create function test.prx_asks(p_user text) returns bigint language sql stable as $$ select count(*) from notification_outbox where code = 'staff_details_needed' and to_address = p_user || '@example.test' $$;
create function test.prx_ask_at(p_days integer) returns bigint language plpgsql as $$ begin perform app.job_staff_details(timestamptz '2026-07-01 10:15 America/Toronto' + make_interval(days => p_days)); return test.prx_asks('prx_det'); end $$;
create temp table prx_tasks as select count(*) as n from tasks;
update staff_profiles set created_at = timestamptz '2026-05-01 10:00 America/Toronto' where user_id in (test.id('prx_det'), test.id('prx_far'), test.id('prx_end'), test.id('prx_lock'));
update staff_profiles set created_at = timestamptz '2026-06-30 10:00 America/Toronto' where user_id = test.id('prx_hire');
select test.eq('one email with everything missing, each item a link to its page; again after 3 days four times, then after 7',
  (select string_agg(test.prx_ask_at(d)::text, ',' order by d) from unnest(array[0, 1, 2, 3, 6, 9, 12, 15, 16]) d), '1,1,1,2,3,4,4,4,5');
select test.eq('the email of a field person with nothing filled in',
  (select string_agg((x ->> 'title') || ' ' || regexp_replace(x ->> 'url', '^https?://[^/]+', ''), ', ' order by o) from (select payload from notification_outbox where code = 'staff_details_needed' and to_address = 'prx_det@example.test' order by created_at limit 1) n,
     jsonb_array_elements(n.payload -> 'items') with ordinality e(x, o)),
  'Driver''s licence number /staff/field/profile#licence, Bank account /staff/field/pay#pay, Pay details for payroll /staff/field/pay#pay-details, Mobile number /staff/field/profile, Birthday /staff/field/profile#bd-t');
select test.eq('queued to be sent as an email; nobody complete, ended, locked or hired yesterday is asked; Admin gets no To do',
  format('%s|%s|%s|%s|%s|%s', (select bool_and(status = 'queued' and status_reason is null) from notification_outbox where code = 'staff_details_needed' and to_address = 'prx_det@example.test'),
    test.prx_asks('prx_far'), test.prx_asks('prx_end'), test.prx_asks('prx_lock'), app.staff_details_missing(test.id('prx_lock')), (select count(*) from tasks) - (select n from prx_tasks)), 't|0|0|0|[]|0');
insert into staff_payout_accounts (user_id, method, account_holder, bank_name, institution_no, transit_no, account_no, account_last4, is_current)
values (test.id('prx_det'), 'bank_transfer', 'Prx Det', 'RBC', '003', '12345', 'v1.a.b', '4321', true);
insert into staff_pay_identity (user_id, legal_name, email, phone, sin_enc, sin_last3, cheque_path) values (test.id('prx_det'), 'Prx Det', 'prx_det@example.test', '4165550100', 'v1.a.b', '123', 'staff-pay/' || test.id('prx_det') || '/' || test.id('prx_det') || '.pdf');
update users set phone = '4165550100' where id = test.id('prx_det');
update staff_profiles set licence_number = 'A1234-12345-12345' where user_id = test.id('prx_det');
select test.eq('only what is still missing is asked', (select string_agg(x ->> 'key', ',') from jsonb_array_elements(app.staff_details_missing(test.id('prx_det'))) x), 'birthday');
update staff_profiles set birthday_month = 4, birthday_day = 5 where user_id = test.id('prx_det');
select test.prx_ask_at(60);
select test.eq('all in: the emails stop', format('%s|%s', test.prx_asks('prx_det'), (select count(*) from staff_details_asks where user_id = test.id('prx_det'))), '5|0');
update staff_payout_accounts set is_current = false where user_id = test.id('prx_det');
update staff_profiles set onboarding_exempt = false, onboarding_done = false, licence_number = null where user_id = test.id('prx_det');
select test.eq('in onboarding, the agreement not signed: the licence number it is made from, no bank account yet',
  (select string_agg((x ->> 'key') || ' ' || (x ->> 'path'), ',') from jsonb_array_elements(app.staff_details_missing(test.id('prx_det'))) x), 'licence /staff/field/profile#licence');
update staff_profiles set agreement_waived_at = now(), agreement_waived_by = test.id('prx_admin'), agreement_waived_reason = 'prx test' where user_id = test.id('prx_det');
select test.eq('still waiting for approval, the agreement settled: the bank account is asked, on the page open to them',
  (select string_agg((x ->> 'key') || ' ' || (x ->> 'path'), ',') from jsonb_array_elements(app.staff_details_missing(test.id('prx_det'))) x), 'bank /staff/field/pay#pay');
update users set staff_notices_off = true where id = test.id('prx_det');
select test.eq('staff notifications turned off: not asked', app.staff_details_missing(test.id('prx_det')), '[]'::jsonb);

-- the settings back as the other suites expect them
update program_settings set va_salary_defaults = '{}'::jsonb;
