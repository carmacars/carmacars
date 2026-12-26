-- 99: REQ-792 (migrations 6260, 6261): the owner debit on Airwallex. An owner with an Airwallex mandate (a cst_ consent) is left to the
-- debit job, which claims, submits and settles through the database; an owner with no Airwallex mandate (none, or a method of the closed
-- processor) has the invoice collected from the next payout, with no Late Fee, no arrears and no "returned" email (REQ-689, kept).
-- HST on an owner payout is counted once (6261). Fixtures "r792".
select test.suite('99 req792 owner debit on airwallex');
select test.mk_owner('r792_a');
select test.mk_vehicle('R792A', 'r792_a', 'managed', 45000, 2500, 3500, date '2026-08-01');
select test.mk_owner('r792_s');
select test.mk_vehicle('R792S', 'r792_s', 'managed', 45000, 2500, 3500, date '2026-08-01');
select test.mk_owner('r792_n');
select test.mk_vehicle('R792N', 'r792_n', 'managed', 45000, 2500, 3500, date '2026-08-01');
create temp table r792_now as select ((app.today() + time '10:00') at time zone 'America/Toronto') as t;
update program_settings set owner_debit_enabled = true where not owner_debit_enabled;
update program_settings set owner_debit_run_hour = 0;  -- the plan is due from the run hour: never depend on the clock hour of the run

select app.record_owner_payment_method(test.id('owner:r792_a'), null, jsonb_build_object('kind', 'pre_authorized_debit', 'brand_or_bank', 'Test Bank',
  'last4', '6789', 'processor_customer_id', 'cus_r792_a', 'processor_method_id', 'cst_r792_a', 'processor_mandate_id', 'cst_r792_a'));
select app.record_owner_payment_method(test.id('owner:r792_s'), null, jsonb_build_object('kind', 'pre_authorized_debit', 'brand_or_bank', 'Old Bank',
  'last4', '1111', 'processor_customer_id', 'cus_r792_s', 'processor_method_id', 'pm_r792_s', 'processor_mandate_id', 'mandate_r792_s'));

insert into owner_invoices (id, owner_id, vehicle_id, kind, period_month, billing_date, status, fees_cents, hst_cents, title)
select test.id('inv:r792:' || k), test.id('owner:' || o), test.id('vehicle:' || v), 'adjustment', null, app.today() - d, 'issued', f, f / 10, k
  from (values ('a_today', 'r792_a', 'R792A', 0, 4000), ('a_old', 'r792_a', 'R792A', 3, 3000), ('s_due', 'r792_s', 'R792S', 0, 2000), ('n_due', 'r792_n', 'R792N', 1, 1000)) x(k, o, v, d, f);
insert into owner_debit_attempts (id, owner_invoice_id, owner_id, attempt_no, debit_on, amount_cents, status, idempotency_key)
select test.id('att:r792:' || k), i.id, i.owner_id, 1, i.billing_date, i.total_cents, 'scheduled', 'r792-' || k
  from owner_invoices i join (values ('a_today'), ('a_old'), ('s_due')) x(k) on i.id = test.id('inv:r792:' || x.k);

select test.eq('an Airwallex consent is an Airwallex mandate; a Stripe-era method is not; none is not',
  app.owner_debit_awx(test.id('owner:r792_a'))::text || '/' || app.owner_debit_awx(test.id('owner:r792_s'))::text || '/' || app.owner_debit_awx(test.id('owner:r792_n'))::text, 'true/false/false');
select test.eq('the jobs plan says the debit job is due', (app.server_jobs_due() ->> 'owner_debit'), 'true');

create temp table r792_out as select app.owner_debit_fallback((select t from r792_now)) as r;
select test.eq('Airwallex owner, due today: left to the job',
  (select a.status || '/' || i.collect_by from owner_debit_attempts a join owner_invoices i on i.id = a.owner_invoice_id where a.id = test.id('att:r792:a_today')), 'scheduled/bank_debit');
select test.eq('Airwallex owner, the job missed it by days: collected from the payout',
  (select a.status || '/' || a.skip_reason || '/' || i.collect_by from owner_debit_attempts a join owner_invoices i on i.id = a.owner_invoice_id where a.id = test.id('att:r792:a_old')), 'canceled/deducted from payouts/payout');
select test.eq('a Stripe-era method: collected from the payout, no Late Fee, not in arrears, no "returned" email',
  (select i.status || '/' || i.collect_by || '/' || (select count(*) from owner_invoice_lines l where l.owner_invoice_id = i.id and l.kind = 'late_fee') || '/'
          || (select in_arrears from vehicles where id = test.id('vehicle:R792S')) || '/'
          || (select count(*) from app_events where entity_id = test.id('att:r792:s_due') and code = 'owner_debit_returned')
     from owner_invoices i where i.id = test.id('inv:r792:s_due')), 'issued/payout/0/false/0');
select test.eq('no bank debit set up: collected from the payout too', (select collect_by from owner_invoices where id = test.id('inv:r792:n_due')), 'payout');
select test.eq('the Admins get the exception email for the moved attempts',
  (select count(*) from app_events where entity_id in (test.id('att:r792:a_old'), test.id('att:r792:s_due')) and code = 'staff_owner_debit_exception'), 2::bigint);
create temp table r792_again as select app.owner_debit_fallback((select t from r792_now)) as r;
select test.eq('run again: nothing more', (select (r ->> 'moved')::int from r792_again), 0);

-- the job's claim, submit and settle (the web job calls these through the public wrappers)
create temp table r792_claim as select x as d from jsonb_array_elements(app.owner_debit_claim((select t from r792_now), 25)) x
  where x ->> 'attempt_id' = test.id('att:r792:a_today')::text;
select test.eq('the claim hands the job the consent', (select d ->> 'payment_method_id' || '/' || (d ->> 'customer_id') || '/' || (d ->> 'method_kind') from r792_claim), 'cst_r792_a/cus_r792_a/pre_authorized_debit');
select test.eq('claimed attempts are submitting', (select status from owner_debit_attempts where id = test.id('att:r792:a_today')), 'submitting');
select app.owner_debit_submitted(test.id('att:r792:a_today'), jsonb_build_object('intent_id', 'int_r792_a', 'status', 'processing', 'mandate_id', 'cst_r792_a', 'bank', jsonb_build_object('name', 'Test Bank', 'last4', '6789')));
select test.eq('submitted: processing, the invoice processing',
  (select a.status || '/' || i.status from owner_debit_attempts a join owner_invoices i on i.id = a.owner_invoice_id where a.id = test.id('att:r792:a_today')), 'processing/processing');
select app.owner_debit_fallback((select t from r792_now) + interval '3 hours');
select test.eq('a processing debit is never moved to the payout', (select status from owner_debit_attempts where id = test.id('att:r792:a_today')), 'processing');
select app.owner_debit_result('int_r792_a', jsonb_build_object('status', 'succeeded', 'bank', jsonb_build_object('name', 'Test Bank', 'last4', '6789')));
select test.eq('settled: the attempt succeeded and the invoice is paid',
  (select a.status || '/' || i.status from owner_debit_attempts a join owner_invoices i on i.id = a.owner_invoice_id where a.id = test.id('att:r792:a_today')), 'succeeded/paid');

-- a debit the bank returns for any reason but insufficient funds adds no Late Fee (Airwallex's own codes are not NSF)
insert into owner_invoices (id, owner_id, vehicle_id, kind, period_month, billing_date, status, fees_cents, hst_cents, title)
values (test.id('inv:r792:ret'), test.id('owner:r792_a'), test.id('vehicle:R792A'), 'adjustment', null, app.today(), 'issued', 5000, 500, 'Returned');
insert into owner_debit_attempts (id, owner_invoice_id, owner_id, attempt_no, debit_on, amount_cents, status, idempotency_key, processor_intent_id, submitted_at)
select test.id('att:r792:ret'), i.id, i.owner_id, 1, app.today(), i.total_cents, 'processing', 'r792-ret', 'int_r792_ret', now() from owner_invoices i where i.id = test.id('inv:r792:ret');
select app.owner_debit_result('int_r792_ret', jsonb_build_object('status', 'requires_payment_method', 'error_code', 'account_closed', 'error_message', 'The account is closed.'));
select test.eq('returned for another reason: failed, no Late Fee',
  (select a.status || '/' || (select count(*) from owner_invoice_lines l where l.owner_invoice_id = a.owner_invoice_id and l.kind = 'late_fee') from owner_debit_attempts a where a.id = test.id('att:r792:ret')), 'failed/0');

-- a consent that failed its verification: the pending method ends
select app.record_owner_payment_method(test.id('owner:r792_n'), null, jsonb_build_object('kind', 'pre_authorized_debit', 'brand_or_bank', 'Pending Bank',
  'last4', '2222', 'processor_customer_id', 'cus_r792_n', 'processor_method_id', 'cst_r792_n', 'processor_mandate_id', 'cst_r792_n'));
update owner_payment_methods set status = 'pending' where owner_id = test.id('owner:r792_n');
select app.owner_debit_setup_failed('cst_r792_n');
select test.eq('verification failed: the pending method is revoked', (select status from owner_payment_methods where owner_id = test.id('owner:r792_n')), 'revoked');

-- 6261: HST on a payout is part of its amount, never added to it
select test.eq('no app function still adds the HST of an owner payout to its amount',
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and p.prokind = 'f'
    and (p.prosrc like '%po.amount_cents + po.hst_cents%' or p.prosrc like '%sum(p.amount_cents + p.hst_cents) amt%'
     or p.prosrc like '%(select sum(p.amount_cents + p.hst_cents) from payouts p where p.payee_type = ''owner''%'
     or p.prosrc like '%coalesce(sum(p.amount_cents + p.hst_cents), 0) from payouts p%'
     or p.prosrc like '%fmt_money(p.amount_cents + p.hst_cents) || coalesce('', due ''%')), 0::bigint);

-- REQ-1030 (6553): the platform switch. Off: an owner-use charge due at once is not claimed, nothing goes to Airwallex; on again: claimed.
insert into owner_invoices (id, owner_id, vehicle_id, kind, period_month, billing_date, status, fees_cents, hst_cents, title)
values (test.id('inv:r792:use'), test.id('owner:r792_a'), test.id('vehicle:R792A'), 'adjustment', null, app.today(), 'issued', 1500, 150, 'use');
insert into owner_debit_attempts (id, owner_invoice_id, owner_id, attempt_no, debit_on, amount_cents, status, idempotency_key, immediate)
values (test.id('att:r792:use'), test.id('inv:r792:use'), test.id('owner:r792_a'), 1, app.today(), 1650, 'scheduled', 'r792-use', true);
update program_settings set owner_debit_enabled = false;
select test.eq('REQ-1030: switch off: the job is not due, the claim hands out nothing, the charge waits',
  (app.server_jobs_due() ->> 'owner_debit') || '/' || jsonb_array_length(app.owner_debit_claim((select t from r792_now), 4)) || '/'
  || (select status from owner_debit_attempts where id = test.id('att:r792:use')), 'false/0/scheduled');
update program_settings set owner_debit_enabled = true;
select test.eq('REQ-1030: switch on: the claim hands it to the job',
  (select count(*) from jsonb_array_elements(app.owner_debit_claim((select t from r792_now), 4)) x where x ->> 'attempt_id' = test.id('att:r792:use')::text), 1::bigint);
select test.ok('privileges: the service role only', has_function_privilege('service_role', 'app.owner_debit_fallback(timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'app.owner_debit_fallback(timestamptz)', 'execute')
  and has_function_privilege('service_role', 'public.server_owner_debit_claim(integer)', 'execute')
  and not has_function_privilege('authenticated', 'public.server_owner_debit_claim(integer)', 'execute')
  and not has_function_privilege('anon', 'public.server_owner_debit_to_payout(uuid,text,text)', 'execute'));

-- REQ-1152 (7675): Airwallex refuses bank debit on our account: one Admin To do, the option hidden with no set-up email, back once it is done
select test.eq('the option is shown before any refusal', (app.owner_debit_summary(test.id('owner:r792_n')) ->> 'setup_refused'), 'false');
select public.server_owner_debit_refused('PAD set-up refused: Airwallex 403 unauthorized: no permission');
select public.server_owner_debit_refused('PAD set-up refused: Airwallex 403 unauthorized: again');
select test.eq('two refusals: one To do, with the reason',
  (select count(*) || '/' || bool_and(detail like '%403 unauthorized%') from tasks where task_type = 'owner_debit_refused' and status = 'open'), '1/true');
select test.eq('an owner whose bank debit works keeps it', (app.owner_debit_summary(test.id('owner:r792_a')) ->> 'setup_refused'), 'false');
select test.eq('Banking and the Debits tab hide it',
  (app.owner_debit_summary(test.id('owner:r792_n')) ->> 'setup_refused') || '/' || (app.admin_owner_debits('{}') #>> '{settings,setup_refused}'), 'true/true');
insert into owner_invoices (id, owner_id, vehicle_id, kind, period_month, billing_date, status, fees_cents, hst_cents, title)
values (test.id('inv:r792:refused'), test.id('owner:r792_n'), test.id('vehicle:R792N'), 'adjustment', null, app.today() + 12, 'issued', 1000, 100, 'refused');
select app.owner_debit_schedule(test.id('owner:r792_n'), app.today() + 12);
select test.eq('no email asks the owner to set it up',
  (select count(*) from app_events where code = 'owner_debit_setup_needed' and payload ->> 'owner_id' = test.id('owner:r792_n')::text), 0::bigint);
select test.mk_user('r792_admin', 'admin');
select test.throws('the sign-up link is refused with the reason',
  format('select app.owner_debit_setup_link(%L, %L)', test.id('r792_admin'), jsonb_build_object('owner', test.id('owner:r792_n'))), '%Airwallex refused bank debit%');
update tasks set status = 'done', completed_at = now() where task_type = 'owner_debit_refused';
select test.eq('the To do finished: the option is back', (app.owner_debit_summary(test.id('owner:r792_n')) ->> 'setup_refused'), 'false');
select test.ok('only the server reports a refusal', not has_function_privilege('authenticated', 'public.server_owner_debit_refused(text)', 'execute')
  and not has_function_privilege('anon', 'public.server_owner_debit_refused(text)', 'execute'));
