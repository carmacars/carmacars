-- 99: REQ-689 (migration 6050): with no bank debit processor (Stripe closed; Airwallex PAD not built yet), a debit that
-- comes due is not sent anywhere: its invoice is collected from the next payout instead, with no Late Fee, no arrears
-- flag and no "returned" email; the Admins get the exception email. Fixtures "r689".
select test.suite('99 req689 owner debit due goes to the payout');
select test.mk_owner('r689_o');
select test.mk_vehicle('R689A', 'r689_o', 'managed', 45000, 2500, 3500, date '2026-08-01');
select test.mk_owner('r689_n');
select test.mk_vehicle('R689N', 'r689_n', 'managed', 45000, 2500, 3500, date '2026-08-01');
create temp table r689_now as select ((app.today() + time '10:00') at time zone 'America/Toronto') as t;
update program_settings set owner_debit_enabled = true where not owner_debit_enabled;

insert into owner_invoices (id, owner_id, vehicle_id, kind, period_month, billing_date, status, fees_cents, hst_cents, title)
values (test.id('inv:r689:due'), test.id('owner:r689_o'), test.id('vehicle:R689A'), 'adjustment', null, app.today() - 1, 'issued', 4000, 520, 'Due'),
       (test.id('inv:r689:later'), test.id('owner:r689_o'), test.id('vehicle:R689A'), 'adjustment', null, app.today() + 5, 'issued', 3000, 390, 'Later'),
       (test.id('inv:r689:nomandate'), test.id('owner:r689_n'), test.id('vehicle:R689N'), 'adjustment', null, app.today() - 1, 'issued', 2000, 260, 'No mandate');
insert into owner_debit_attempts (id, owner_invoice_id, owner_id, attempt_no, debit_on, amount_cents, status, idempotency_key)
select test.id('att:r689:' || k), test.id('inv:r689:' || k), test.id('owner:r689_o'), 1, case k when 'due' then app.today() - 1 else app.today() + 5 end,
       i.total_cents, 'scheduled', 'r689-' || k
  from unnest(array['due', 'later']) k join owner_invoices i on i.id = test.id('inv:r689:' || k);

create temp table r689_out as select app.owner_debit_no_processor((select t from r689_now)) as r;
select test.eq('precondition: the second owner has no bank debit set up', app.owner_debit_mandate(test.id('owner:r689_n')) is null, true);
select test.ok('moved to the payout: the due one and the one with no bank debit (and any other of this database)', (select (r ->> 'moved')::int from r689_out) >= 2);
select test.eq('no bank debit set up: collected from the payout too, still issued',
  (select status || '/' || collect_by from owner_invoices where id = test.id('inv:r689:nomandate')), 'issued/payout');
select test.eq('the due invoice: still issued, now collected from the payout, no debit day',
  (select status || '/' || collect_by || '/' || coalesce(debit_on::text, 'none') from owner_invoices where id = test.id('inv:r689:due')), 'issued/payout/none');
select test.eq('its attempt ends without a charge, with the reason',
  (select status || ':' || skip_reason || ':' || failure_code from owner_debit_attempts where id = test.id('att:r689:due')), 'canceled:deducted from payouts:processor_unavailable');
select test.eq('no Late Fee', (select count(*) from owner_invoice_lines where owner_invoice_id = test.id('inv:r689:due') and kind = 'late_fee'), 0::bigint);
select test.eq('the car is not flagged in arrears', (select in_arrears from vehicles where id = test.id('vehicle:R689A')), false);
select test.eq('no "returned" email to the owner',
  (select count(*) from app_events where entity_id = test.id('att:r689:due') and code = 'owner_debit_returned'), 0::bigint);
select test.eq('the Admins get the exception email',
  (select count(*) from app_events where entity_id = test.id('att:r689:due') and code = 'staff_owner_debit_exception'), 1::bigint);
select test.eq('audited', (select count(*) from audit_log where action = 'owner_debit_to_payout' and entity_id in (test.id('inv:r689:due')::text, test.id('inv:r689:nomandate')::text)), 2::bigint);
select test.eq('the later debit is left for its day',
  (select a.status || '/' || i.collect_by from owner_debit_attempts a join owner_invoices i on i.id = a.owner_invoice_id where a.id = test.id('att:r689:later')), 'scheduled/bank_debit');

create temp table r689_again as select app.owner_debit_no_processor((select t from r689_now)) as r;
select test.eq('run again: nothing more', (select (r ->> 'moved')::int + (r ->> 'canceled')::int from r689_again), 0);
select test.ok('privileges: the service role only', has_function_privilege('service_role', 'app.owner_debit_no_processor(timestamptz)', 'execute')
  and not has_function_privilege('authenticated', 'app.owner_debit_no_processor(timestamptz)', 'execute'));
