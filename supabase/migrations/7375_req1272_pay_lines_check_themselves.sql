-- 7375 (REQ-1272, owner Dec 22: "Please make sure that I never have to review this stuff manually ever again. It's very irritating,
-- and make sure that all staff are getting paid out as well."): the monthly pay run checks itself, line by line.
--   1. app.pay_line_problem: what is wrong with one pay line, in words; null when it may be paid. Only a line with a problem is
--      held, with one To do for it that closes by itself once the line is right. Every other line is paid.
--   2. Someone still clocked in no longer stops everyone's pay: they wait alone, their hours stay open
--      for a fix, and their line is added once the shift is fixed.
--   3. The approval alert and To do come only when the site could not approve the run.
create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_old in d) = 0 then raise exception '7375: the text to change was not found in %', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

create function app.pay_line_problem(l field_pay_lines) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case
    when app.pay_line_expense_checks(l.reimbursement_ids) <> '[]'::jsonb then 'An expense has more HST than its amount allows'
    when l.gross_cents <> l.wage_cents + l.overtime_cents + l.salary_cents + l.commission_cents + l.vacation_cents + l.reimbursement_cents + l.adjustment_cents
      or l.net_cents <> l.gross_cents - l.deductions_cents then 'The parts of the pay do not add up'
    when l.net_cents <= 0 then 'There is nothing left to pay after deductions'
    when l.reimbursement_cents <> (select coalesce(sum(b.amount_cents), 0) from staff_reimbursements b where b.id = any (l.reimbursement_ids) and b.staff_id = l.staff_id and b.status = 'owed')
      then 'An expense changed after the pay was worked out'
    when exists (select 1 from field_pay_lines o join field_pay_runs r on r.id = o.run_id
                  where o.id <> l.id and o.staff_id = l.staff_id and r.status <> 'void' and (o.commission_ids && l.commission_ids or o.reimbursement_ids && l.reimbursement_ids))
      then 'A commission or an expense is on two pay lines'
  end
$$;

-- one To do for each line held by a check, closed once the line is right or no longer waits
create function app.pay_line_checks_todo() returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r record;
begin
  for r in select l.id, l.staff_id, coalesce(u.full_name, u.email) as name, l.statement_number, x.period_start, app.pay_line_problem(l) as why
             from field_pay_lines l join field_pay_runs x on x.id = l.run_id join users u on u.id = l.staff_id
            where x.status = 'approved' and x.payouts_held_at is null and l.status = 'pending' and l.currency = 'CAD' and l.gross_cents > 0 and not app.staff_is_test(l.staff_id) loop
    if r.why is null then continue; end if;
    continue when exists (select 1 from tasks t where t.dedupe_key = 'pay_line_check:' || r.id and t.status in ('open', 'in_progress', 'waiting'));
    perform app.raise_task(p_type => 'pay_line_check', p_title => format('%s is not paid yet: %s', r.name, lower(left(r.why, 1)) || substr(r.why, 2)),
      p_detail => format('Pay statement %s (%s) is held. Everyone else is paid. Fix it on Admin > Money > Payroll and it is paid by itself.', r.statement_number, app.fp_period_label(r.period_start)),
      p_related_table => 'field_pay_lines', p_related_id => r.id, p_priority => 'high', p_queue => 'admin', p_dedupe => 'pay_line_check:' || r.id);
  end loop;
  update tasks t set status = 'done', completed_at = now(), completion_note = 'The pay line is right now'
   where t.task_type = 'pay_line_check' and t.status in ('open', 'in_progress', 'waiting')
     and not exists (select 1 from field_pay_lines l where l.id = t.related_id and l.status = 'pending' and app.pay_line_problem(l) is not null);
end $$;

-- the body of fp_run_refresh for a whole draft run, or for one person missing from an approved one
do $$
declare d text := pg_get_functiondef('app.fp_run_refresh(uuid)'::regprocedure);
  procedure_name constant text := 'app.fp_run_refresh(p_run uuid)';
  o1 constant text := $q$if r.status <> 'draft' then raise exception$q$;
  o2 constant text := 'delete from field_pay_lines where run_id = r.id;';
  o3 constant text := 'where not app.staff_is_test(sp.user_id) and (app.payroll_pays_hours(';
begin
  if position(procedure_name in d) = 0 or position(o1 in d) = 0 or position(o2 in d) = 0 or position(o3 in d) = 0 then raise exception '7375: fp_run_refresh is not the text expected'; end if;
  d := replace(d, procedure_name, 'app.fp_run_lines(p_run uuid, p_staff uuid)');
  d := replace(d, o1, $q$if (p_staff is null and r.status <> 'draft') or (p_staff is not null and r.status <> 'approved') then raise exception$q$);
  d := replace(d, o2, $q$if p_staff is null then delete from field_pay_lines where run_id = r.id;
  elsif exists (select 1 from field_pay_lines where run_id = r.id and staff_id = p_staff) then return 0; end if;$q$);
  d := replace(d, o3, 'where (p_staff is null or sp.user_id = p_staff) and not app.staff_is_test(sp.user_id) and (app.payroll_pays_hours(');
  execute d;
end $$;
create or replace function app.fp_run_refresh(p_run uuid) returns integer
language sql security definer set search_path = public, app, pg_temp as $$ select app.fp_run_lines(p_run, null) $$;

-- the days of an approved run are locked, except for the person who was left out of it: their hours can still be fixed
create function app.fp_locked_for(p_day date, p_staff uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.fp_locked(p_day) and not exists (select 1 from field_pay_runs r join tasks t on t.dedupe_key = 'payroll_open_shift:' || p_staff || ':' || r.id
     where r.status = 'approved' and p_day between r.period_start and r.period_end and not exists (select 1 from field_pay_lines l where l.run_id = r.id and l.staff_id = p_staff))
$$;
do $$
declare
  f text;
  d text;
begin
  foreach f in array array['app.field_shift_guard()', 'app.field_shift_void(uuid,jsonb)', 'app.fp_shift_json(field_shifts,boolean)'] loop
    d := pg_get_functiondef(f::regprocedure);
    if d !~ 'app\.fp_locked\(app\.local_date\((new|old|x)\.\w+\)\)' then raise exception '7375: no lock found in %', f; end if;
    execute regexp_replace(d, 'app\.fp_locked\(app\.local_date\((new|old|x)\.(\w+)\)\)', 'app.fp_locked_for(app.local_date(\1.\2), \1.staff_id)', 'g');
  end loop;
end $$;

-- a person left out of an approved run because they were still clocked in: their line is added once the shift is fixed
create function app.payroll_late_people() returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  t record;
  n integer := 0;
begin
  for t in select x.id, x.related_id as run_id, split_part(x.dedupe_key, ':', 2)::uuid as staff_id from tasks x join field_pay_runs r on r.id = x.related_id
            where x.task_type = 'payroll_open_shift' and x.status <> 'cancelled' and r.status = 'approved'
              and not exists (select 1 from field_pay_lines l where l.run_id = r.id and l.staff_id = split_part(x.dedupe_key, ':', 2)::uuid)
              and not exists (select 1 from field_shifts f where f.staff_id = split_part(x.dedupe_key, ':', 2)::uuid and f.ended_at is null and f.voided_at is null and app.local_date(f.started_at) <= r.period_end) loop
    perform app.fp_run_lines(t.run_id, t.staff_id);
    update field_pay_lines set statement_number = 'PS-' || nextval('field_pay_statement_seq') where run_id = t.run_id and staff_id = t.staff_id and statement_number is null;
    update tasks set status = 'done', completed_at = now(), completion_note = 'The shift was fixed and the pay added' where id = t.id and status <> 'done';
    n := n + 1;
  end loop;
  if n > 0 then perform app.staff_payouts_build(app.system_admin()); end if;
  return n;
end $$;

do $$
declare f text;
begin
  foreach f in array array['app.pay_line_problem(field_pay_lines)', 'app.fp_locked_for(date, uuid)', 'app.pay_line_checks_todo()', 'app.fp_run_lines(uuid, uuid)', 'app.payroll_late_people()'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- only a line with no problem is approved for sending, whichever way it gets there
select pg_temp.patch_fn('app.payroll_release_held()'::regprocedure, 'app.academy_hours_held(l.staff_id) is null', 'app.academy_hours_held(l.staff_id) is null and app.pay_line_problem(l) is null');
select pg_temp.patch_fn('app.field_pay_run_approve(uuid, jsonb)'::regprocedure, 'app.academy_hours_held(l.staff_id) is null for update of x', 'app.academy_hours_held(l.staff_id) is null and app.pay_line_problem(l) is null for update of x');
select pg_temp.patch_fn('app.field_pay_run_approve(uuid, jsonb)'::regprocedure, E'  return v || jsonb_build_object(\'airwallex\'', E'  perform app.pay_line_checks_todo();\n  return v || jsonb_build_object(\'airwallex\'');

-- the site's own approval leaves out who is still clocked in; an Admin's still says who it is
select pg_temp.patch_fn('app.field_pay_run_approve_pre6503(uuid, jsonb)'::regprocedure, 'if v_open is not null then raise', $n$if v_open is not null and not coalesce((p ->> 'auto')::boolean, false) then raise$n$);
select pg_temp.patch_fn('app.field_pay_run_approve_pre6503(uuid, jsonb)'::regprocedure, $o$  if not exists (select 1 from field_pay_lines where run_id = r.id) then raise$o$, $n$  if v_open is not null then
    perform app.raise_task(p_type => 'payroll_open_shift', p_title => format('%s never clocked out: set when they finished', coalesce(u.full_name, u.email)),
      p_detail => format('Their %s pay waits for it. Everyone else is paid. Admin > Money > Hours > Clock out for them; their pay then goes out by itself.', app.fp_period_label(r.period_start)),
      p_related_table => 'field_pay_runs', p_related_id => r.id, p_priority => 'high', p_queue => 'admin', p_dedupe => 'payroll_open_shift:' || u.id || ':' || r.id)
      from users u where exists (select 1 from field_shifts x where x.staff_id = u.id and x.ended_at is null and x.voided_at is null and app.local_date(x.started_at) <= r.period_end)
       and not app.staff_is_test(u.id);
    delete from field_pay_lines y where y.run_id = r.id
       and exists (select 1 from field_shifts x where x.staff_id = y.staff_id and x.ended_at is null and x.voided_at is null and app.local_date(x.started_at) <= r.period_end);
  end if;
  if not exists (select 1 from field_pay_lines where run_id = r.id) then raise$n$);

-- daily: late people and late fixes are paid, the To dos follow
select pg_temp.patch_fn('app.payroll_upkeep(date)'::regprocedure, '  perform app.payroll_release_held();', E'  perform app.payroll_late_people();\n  perform app.payroll_release_held();\n  perform app.pay_line_checks_todo();');

-- the approval alert and To do: only when the site did not approve the run
select pg_temp.patch_fn('app.payroll_month_tick(timestamptz)'::regprocedure, '  if r.prepared_at is null then', $n$  if (app.settings()).payroll_auto_approve and app.system_admin() is not null then
    begin
      update field_pay_runs set prepared_at = coalesce(prepared_at, now()) where id = r.id;
      perform app.field_pay_run_approve(app.system_admin(), jsonb_build_object('run_id', r.id, 'auto', true));
      insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
      values (app.system_admin(), 'payroll_auto_approved', 'field_pay_runs', r.id::text, jsonb_build_object('req', 'REQ-1080', 'lines', n));
      return jsonb_build_object('due', true, 'run_id', r.id, 'lines', n, 'approved', true);
    exception when others then
      -- left for an Admin, with the reason
      perform app.staff_alert('payroll_ready', 'field_pay_run', r.id, 'auto:' || r.id,
        'Payroll not approved by itself: ' || app.fp_period_label(r.period_start), left(sqlerrm, 300) || '. Approve it on Admin > Money > Payroll.',
        jsonb_build_object('path_admin', '/admin/money/field-pay?date=' || r.period_start));
    end;
  end if;
  if r.prepared_at is null then$n$);
do $$
declare d text := pg_get_functiondef('app.payroll_month_tick(timestamptz)'::regprocedure);
  a integer;
  b integer;
begin
  -- the old approval at the end of the job goes: it now runs before the alert
  a := position(E'  if (app.settings()).payroll_auto_approve and app.system_admin() is not null then\n    begin\n      v_total := ' in d);
  b := position(E'  return jsonb_build_object(\'due\', true, \'run_id\', r.id, \'lines\', n);' in d);
  if a = 0 or b < a then raise exception '7375: the old approval was not found in payroll_month_tick'; end if;
  execute substr(d, 1, a - 1) || substr(d, b);
end $$;

-- GUIDES 7375 START (generated by supabase/seed/gen-guides.mjs from docs/guides/content; do not edit by hand)
select app.guide_release_section('admin', 'owner-money', 'chapter', 'owners-and-onboarding', 'Owner fee invoices are issued on the notice day and debited on the 15th. Invoices of any amount are made by hand, as drafts first. Statements are built, approved and issued each month, and payouts follow.

## Owner invoices

**Money** > **Owner money**, the **Invoices** tab. Every owner invoice, drafts and voids included. The same list is on each owner''s and each application''s Invoices tab.

1. Filter by Drafts, Open, Partly paid, Paid, Failed, In arrears or Void, or search by invoice number or owner. Open an invoice to see everything about it.
2. **New invoice** makes an invoice of any amount for an owner''s car, for example a registration fee of $123.45.
3. The monthly run and tracker invoices: **Run the monthly invoices** issues the invoices for the 15th by hand, for a missed month (never twice); **Issue all tracker invoices** bills the Tracker Install for each car waiting for its tracker.

![](/guides/img/admin-14-owner-invoices-desktop-dc4ed1f1.jpg "desktop; size: 1440 1060; address: carmacars.ca/admin/invoices; pins: 1 83.3 22.4, 2 41.7 35.7, 3 29.0 43.4")

## Make, edit and issue an invoice

A new invoice is a draft: the owner sees nothing and it is never debited until you issue it.

1. Choose the car, a title (for example Registration fee) and, if you like, the due date (empty: 7 days after it is issued). Each line: the description, the quantity, the unit amount to the cent, HST on or off, and a note. **Add a line** for more.
2. **Save as draft** to come back to it, or **Save and issue** to send it now. On a draft''s page, **Issue and email** sends it.
3. Paid another way? Press **Already paid outside the platform** on the invoice: choose how (e-Transfer, cash, cheque, bank transfer or card outside the platform), the date and the reference. A draft is issued without the invoice email first, the payment is recorded, and the owner gets no email unless you tick **Email the owner a receipt**. To record a smaller or extra payment, press **Record payment**. The page lists the payments with their receipts, the automatic debits, the emails sent and the history.
4. **Resend email** sends the invoice again. **PDF** opens it as a PDF.

## Combine invoices into one

Each charge keeps its own invoice. A combined invoice lists an owner''s open invoices as one line each, so the owner pays one amount.

1. On the owner''s **Invoices** tab, press **Combine open invoices into one**. Every open and draft invoice with something owing goes on it. The owner sees nothing yet.
2. On the combined invoice, **Remove** takes a line off (that invoice stands alone again). **Issue to the owner (no email)** shows it in the owner''s portal and issues its drafts, without an email.
3. Paid by one e-Transfer? Press **Record a payment** on the combined invoice. It pays the oldest invoice first, then the next, with no receipt email. A payout deduction or a payment on one invoice also lowers what the combined invoice says is owing.
4. **Void** with a reason ends the combined invoice. Every invoice on it stands alone again, with what was paid on it kept.
5. Owners can combine their own open invoices too (Money > Invoices). Theirs is issued at once and they can split it again; one you made only you can void.

## Owner payout choice

An owner with open invoices chooses on their portal: take them off the payout (the default) or pay them first. The owner''s **Invoices** tab shows the choice.

1. Pay first: the statement leaves the invoices off, and the payout cannot be approved on the call while any of them is open. The refusal lists them.
2. To pay out now anyway, press **Deduct from the payout instead**. Draft statements are rebuilt with the invoices taken off; an approved statement''s payout can then be approved, and its invoices come off the next statement.
3. **Let the owner pay first** sets the other way for them.

## Correct an issued invoice

An issued invoice is never edited. You void it and issue a corrected one.

1. Press **Void**, write the reason (the owner reads it), keep Make a corrected invoice from it ticked, and press **Void the invoice**. Its scheduled debit is cancelled and the owner is told.
2. The corrected invoice opens as a draft with the same lines. Fix the amounts and press **Save and issue**.
3. Already paid? Void the payment first, or press **Credit note** for the amount to give back: it gets its own number and the owner sees it.

Invoices issued before October 20, 2026 at the old default (for example $904.00, or $1,017.00 when the Insurance Fee was $450.00) are not changed by themselves. Where an owner agreed another amount, void them and reissue at the agreed amount.

## The automatic debit

The debit runs by itself. Your job is to watch for payments the bank sends back and owners with no bank debit set up.

It runs only while **Owner bank debit on Airwallex** is on in Settings, Owner debits and statement emails. Off, no bank debit is sent and the Debits tab says Automatic debits are off. A renter''s debit card is a separate setting, Card types accepted.

:::flow
Notice day | Invoices issued, one notice per owner, 10 days before
Debit day | The 15th from 6:00: one debit per invoice
Cleared | The invoice is paid
Returned, insufficient funds | The Late Fee (5% of the unpaid insurance, plus HST) is added once; the same amount is tried again within 30 days
Returned for another reason | No retry and no Late Fee: the debit pauses and you get a task
:::

1. The tiles show the next debit day and notice day, scheduled, processing, cleared and returned debits.
2. How it runs explains the policy in words, read from Program settings.
3. Scheduled and processing lists each debit. **Pause** holds one (a reason is needed).
4. Owners lists each owner''s bank debit. Use **Pause**, **Resume**, **Send a notice now** or, with no bank debit set up, **Send the sign-up link**.

![](/guides/img/admin-15-owner-debits-desktop-f65f061a.jpg "desktop; size: 1440 920; address: carmacars.ca/admin/debits; pins: 1 21.8 21.7, 2 21.5 35.5, 3 91.5 75.4, 4 84.7 94.7")

5. Results: each debit, cleared or returned, with the bank''s reason.
6. Run log: each notice and debit run, with its counts.
7. Notices sent: who was told what, for which debit day.

![](/guides/img/admin-15-owner-debits-desktop-8d4682bc.jpg "desktop; size: 1230 520; address: carmacars.ca/admin/debits; pins: 5 11.0 14.4, 6 10.2 52.3, 7 15.4 89.8")

Insufficient funds: the Late Fee (5% of the unpaid insurance, plus HST; $50.00 on an invoice with no insurance) is added to that invoice once and collected with the owner''s next debit, and the original amount is tried again within 30 days, as section 4.4 of the Enrollment Agreement sets out. The retry is never more than the original amount. Returned again: the invoice is in arrears and you get a task. Any debit missed (returned for another reason, too late to retry, or a retry still waiting) comes off the owner''s next revenue statement by itself: when the statement is built, the invoice goes in arrears (a waiting retry is cancelled) and the statement deducts it. Nothing to do.

> Watch out: Returned for any other reason (account closed, payment stopped, no authorization): there is no retry and no Late Fee. The owner''s debit pauses, the owner gets an email asking them to fix the account or pay another way, and you get a task. A debit is never more than its notice said. An owner with no bank debit set up gets an email on the notice day and you get a task; nothing is debited for them.

## Before the debit day: the Debit preview

The top of the Debits tab shows the coming debit day.

1. **Debit preview** lists each owner with something to debit: the total, whether a bank debit is set up, whether the notice went, and each invoice in one line: the amount, the car, the fee (monthly fee, first and last month, tracker install, adjustment, late fee), the period and how it was worked out, such as "prorated: 20 of 30 days". The line opens the invoice.
2. Something looks wrong? Press **Hold** beside the owner and give the reason. Nothing is debited for that owner until you press **Resume**.
3. **Fee check** compares the month''s invoices with each car''s signed terms: no monthly fee on a flat monthly payment, a Turo-Only car, a shareholder''s car or a company car, nothing before the Enrollment Date, and the amount the terms give. It changes nothing: void and reissue an invoice that does not match. Each production deploy prints the same check.

## When a debit can''t go ahead

You get one email: "Can''t collect $X from the owner: the reason". The reasons are the words of the owner guide: no bank debit set up, owner cancelled the debit at their bank, amount went up after the notice, the bank sent the payment back. The email lists each amount in one line and has one button that fixes it.

1. **Send the sign-up link** opens the Debits tab on that owner. Press **Send the sign-up link** again there: the owner gets the email to set up their bank debit.
2. **Send a new notice** opens the same place with **Send a new notice** for the new amount.
3. **Open the invoice** opens the invoice to record a payment made another way.

## Owner statements

**Money** > **Owner money**, the **Statements** tab

1. Press **Build all for a month** (or **Build one**).
2. Open each draft. Drafts update by themselves every 10 minutes (**Rebuild** does it at once). A clean draft approves itself on its payout date and its payout goes out once the owner''s profile, agreement and bank are done; a draft with a problem stays a draft with a To do: fix it, then **Approve**. An unpaid owner invoice the payout cannot cover shows as Still owed and comes off the next statement.
3. Press **Issue to the owner**. **Reissue** sends a corrected copy; **CSV** exports it.
4. **Every fee, booking by booking**, at the foot of a statement: each booking''s fees, payments and split, per car and in total, with **Download CSV** and **Download PDF**. A shareholder owner sees the same once the statement is approved.

![](/guides/img/admin-16-statements-desktop-43a313ea.jpg "desktop; size: 1440 400; address: carmacars.ca/admin/statements; pins: 1 79.9 27.3")

![An approved statement: the owner gets it by email with the PDF on the 10th, and payouts follow under Payouts.](/guides/img/admin-17-statement-desktop-106ee57f.jpg "desktop; size: 1440 520; address: carmacars.ca/admin/statements/2eedf660-50ce-4bd9-86d6-01bbe149c000; pins: 3 86.0 22.7")

## This run: every payout of the month

**Money** > **Owner money**, the **This run** tab. One table of every payout of the month being paid, read live from the statements, invoices and pay run; nothing on it is typed.

1. Each owner has a row, shareholders and owners with $0 included: what the cars earned, the unpaid balance brought forward, each invoice taken off (**More** shows the month it covers), other costs, what is carried to the next statement, what is paid, and its status with what it waits on.
2. Staff rows come from the pay run: gross, deductions, reimbursed and net.
3. Total to pay is the sum of the rows: exactly what the run sends.
4. While the run is held, nothing goes to Airwallex. Check the rows, then press **Approve this run**: every held statement is approved, its payout is made and the held staff pay is released.

## Staff commissions

**Money** > **Company**, the **Commissions** tab. Nothing is paid automatically.

:::flow
Not earned yet | The rental is ahead, or not paid in full
Pending approval | Completed and paid in full; a Sales month once it has ended
Approved | You approved it; the staff member is told
Paid | You recorded the payment; the staff member is told
Reversed | Cancelled, refunded or charged back; after payment it comes off the next payment
:::

1. By person shows each staff member''s month (Sales: rental days of 100 and the tier), what is not earned yet, pending approval, approved and paid.
2. Press **Approve** on a person (everything that may be approved now) or on one commission.
3. Press **Record a payment**: choose how it was paid (e-Transfer, bank transfer, Wise, cash, the monthly pay statement or another way), the reference and the date.
4. **Prices to review** lists prices typed by hand; **Sourcing claims** lists staff who say they sourced a website request; **Payments made** lists each payment.
5. **Owner requests** lists the commission each salesperson asks for an owner they brought in: a flat amount, or a percent of the company''s share or of the cars'' rental revenue, for a number of months or for as long as the car is with us. Press **Approve**, **Change and approve** (your terms, with a note) or **Decline**. Nothing accrues before you approve. A flat amount is earned at the owner''s first paid rental, once; a percent on each paid rental of the owner''s cars in the time approved. Each then comes to the list above for approval.
6. Who sourced an owner: the owner''s page, **Sourced by**. Only an Admin changes it, with a reason. A waiting request of the person before is withdrawn; an approved one, with what it has not paid yet, goes to the new person.

|  | Commission |
| --- | --- |
| Sales | By rental days of the month: under 50 days 10%, from 50 days 15%, from 100 days 20%, on all that month''s rentals |
| An owner a salesperson brought in | The request you approved. A CarmaCars expense, never deducted before Owner Revenue; none on CarmaCars'', a partner''s or a shareholder''s cars |
| Field staff | 10% (also the field referral fee). Customer service, Fleet and Finance staff get no sales credit or commission, ever: their help is credited as Helped by on the booking and on their scorecard |
| Base | The rental charge before tax, after discounts, with late extra days; never delivery, kilometres, add-ons or anything else bought. Only a refund of the rental charge comes off |
| On the owner statement | An owner''s car: deducted with the kickbacks before Owner Revenue, its own line on the statement. A partner''s car: from CarmaCars'' commission. A CarmaCars-owned car: a CarmaCars expense |

> Tip: A commission that changes after an owner statement was built (a refund, or the month''s Sales tier) goes on the owner''s next statement as an adjustment line.

## Field pay

**Money** > **Company**, the **Field pay** tab. Field staff clock in and out on their phones (My hours); the pay of each month is worked out on the 10th of the next month and waits for your Approve.

:::flow
Clocked in and out | Field staff press Clock in and Clock out; Fleet or you fix a forgotten clock-out
Pay run ready on the 10th | Hours times the hourly rate, plus the approved commissions and reimbursements; you get a To do
Approved | The figures are frozen, the period''s hours are locked, the statements are numbered
Paid | Airwallex paid their bank account, or you recorded how you paid; they get their statement by email
:::

1. The tab **Pay run** shows the month before (a pay period is a calendar month). **Earlier period** and **Later period** move between months.
2. On the 10th (Settings > Program, payroll_pay_day) the run of the month before is made by itself, and you get an alert and the To do Approve the staff payroll. **Start the payroll** makes it earlier once the month has ended: one line for each person with hours times their hourly rate, plus the staff commissions and referral fees approved by the time it is worked out (see Staff commissions). **Refresh the figures** takes in a change made since.
3. Press **Approve**. The month''s hours are locked, each line gets a statement number and the figures are frozen. On the 10th the run approves itself (setting payroll_auto_approve); a line to a Canadian bank account is sent by Airwallex that day, as the staff member entered it; a Canadian-dollar line without a bank account waits, the person gets an email and a card on their portal asking for one, and their pay goes out by itself the moment they save it. Only a line in another currency goes on the To do Pay overseas staff. Someone still clocked in blocks it: fix their shift under **Hours** first. **Withdraw** takes an approved run back while no payment is recorded.
4. Press **Record payment** on a line you paid by hand: choose e-Transfer, bank transfer or cash, the reference (not needed for cash) and the date. The commissions and reimbursements in the line are marked paid and the person gets their pay statement by email (**Send again** repeats it). The statement''s number opens its PDF; **CSV** gives the run for your accountant.
5. **Hours** lists everyone''s shifts of the period. **Add hours** enters a shift for someone who forgot to clock in, **Change** fixes one and **Remove** takes one out. Each needs a reason and is kept in a log. Fleet does the same under Field hours but sees no pay.
6. **Hourly rates** shows each person''s rate: CA$18.00 an hour unless you give them their own with **Set the rate** (a reason is needed). A pay run keeps the rate it was started with.

|  | Field pay |
| --- | --- |
| Overtime | Off. Settings > Program, Field pay: pay overtime, after 44 hours in a week, at 150% of the rate |
| Vacation pay | Employees get 4% of their wages, overtime and commissions on each pay (Settings > Program, Field pay can raise it) |
| Deductions | Staff who work in person in Ontario (field staff and in-person Sales) are employees: CPP, EI and income tax come off each pay by the CRA''s formulas, and Net pay is what is sent. Overseas staff are contractors: nothing comes off. Reimbursements are never taxed |
| The CRA | A To do each month gives the amount to pay the CRA by the 15th (deductions plus the employer''s CPP and EI). To dos also ask for the payroll account, a Record of Employment when an employee leaves, and the T4s in February. Paid in the year, by employee, on the Payroll page has the totals |
| Commissions that net to nothing | A person whose approved commissions add up to nothing or less (a clawback) is not paid them this period: they carry to the next |

> Tip: A shift of more than 16 hours (a setting) is refused, and so are hours that overlap another shift of the same person. The field staff member sees their hours and statements under My hours on their phone.

## Company model

Money > **Company model** is the CarmaCars model workbook, live: the actuals, the forecast and the pro forma on one page. Admins only (not Finance). Never share it: investors have their own sheets in the investor portal.

1. **Forecast**: the latest actual month, the EBITDA break-even month, the next 12 months'' EBITDA and the lowest cash, a chart of EBITDA and cash, and 36 months marked A (actual) or F (forecast): cars, utilization, revenue per rented day, revenue, costs, EBITDA, investor returns, tax and cash.
2. **Actuals**: filled in by themselves every hour from the bookings, payments, payouts, expenses and investments. Rental earned is spread over each rental''s days (before HST, insurer-billed and renter-billed apart, placeholders left out), with fees by kind, cash received by method, rentals and rented days, owner and partner shares, commissions, kickbacks, expenses by category and investor payouts. **Refresh actuals now** recomputes them at once.
3. **Pro forma 5 years**: each year''s income statement, cash flow and key figures.
4. **Assumptions**: growth, the utilization ramp, rates, monthly costs, hires, planned capital raises, the fleet insurance premium and tax. Press **Save the assumptions**; the forecast, the pro forma and the download use them at once. A field marked "From the actuals" left blank uses the latest complete month.
5. **Download as Excel**: the full internal workbook with live formulas and the current actuals.

> Tip: Enter the fleet insurance premium under Assumptions; until then it counts as $0 and profit is overstated. Enter each month''s costs in Money > Expenses: a cost line with nothing entered for an actual month uses the assumption, marked est.

## Payroll for everyone (release 35)

**Money** > **Payroll** is one run a month for the field staff (hours), customer service, Fleet and Finance (salary) and everyone''s approved commissions and reimbursements, Sales included.

1. A salaried person is paid their monthly salary, for the days they were employed in the month. A US-dollar salary has its own line, paid by hand (OnlineJobs); that person''s Canadian-dollar commissions and reimbursements are a second line. The salary is their own (**Set the salary**, with a reason), else the monthly pay they were hired at, else their role''s (Program settings, va_salary_defaults), in US dollars unless set otherwise.
2. It is ready on the 10th with a To do for you. Finance can add a bonus or deduction (**Add a bonus or deduction**, with the reason) before you approve, or prepare it earlier with **Start the payroll** and **Send for approval**.
3. You press **Approve**: Airwallex sends the lines to Canadian bank accounts. For the rest, pay as the To do lists, then **Record all payments** (one method and reference; each stub number is added to it) or **Record payment** line by line. Each person gets their stub by email and in their portal.
4. A line marked **Held** is for a Field, customer service, Fleet or Finance person who has not passed the whole academy: **Record payment** is not offered, and **Record all payments** skips it and tells the person. It is never lost: the first **Record all payments** after they pass, pays it in full and notes the release on the line. **Commission held** beside **To pay** means only the commission, bonuses and referral fees wait (for anyone mid-academy); a commission payout to them is refused with the reason. Program settings, **Academy: hold pay for hours**, turns the hours part off.

> Tip: Admin > Team also has **Schedules** (each role''s days and hours, anyone''s own, who is late today) and **KPIs** (every staff member''s KPIs for a week against the targets in Program settings).

> Good to know: The townhall page: pick the craziest story, enter the week''s social media figures, add the recording link, and mark anyone present or absent. Staff who miss two townhalls in a row are locked until you press **Unlock** on the staff list.

> Good to know: Meetings, on the townhall page, lists the last eight townhalls and the next four. A townhall nobody attended is recorded as not held and counts nobody absent. **This townhall did not happen** does the same for a past one (its absences and alerts are cleared, and a lockout it caused is lifted). **Cancel this townhall** on an upcoming one sends no reminders for it; **Put it back on** undoes that.

> Good to know: Each renter and lead shows an Intent card (hot, warm or cold, with the budget, car, length, dates, urgency, delivery and coverage they mentioned). The live map shows it on each pin. Rules fill the gaps; there is no AI top-up.

> Good to know: Investors see Search traction under the deck: Google clicks and impressions of the last 28 days, indexed pages and the weekly trend. Type the indexed pages from Search Console on the investor deck page under Investors (no API exists for it).

## Company statements

**Money** > **Company**, the **Monthly statements** tab: CarmaCars'' own monthly statement, in twelve sections.

1. Choose the month. The tiles show revenue, fees, refunds, expenses and the company net.
2. Switch between Total, Per owner and Per vehicle.
3. Download **PDF**, **PDF by owner** or **PDF by vehicle**, or press **Email me the PDFs**.
4. **Finalize** freezes the month. **Rebuild** works until then.

![](/guides/img/admin-18-company-statements-desktop-8e2738ed.jpg "desktop; size: 1440 760; address: carmacars.ca/admin/reports; pins: 1 20.8 28.0, 2 19.4 59.3, 3 77.1 15.5, 4 46.9 15.5")

### Fees taken from the revenue statement
On an owner''s page, the **Fees** button sets **How fees are paid**: **Bank debit** (the default) or **Take from revenue statement**. Taken from the statement, the owner''s invoices (not the upfront one) are not debited: the next owner statement pays each one from the payout, as far as it goes, with the line "Invoice INV-..., paid from statement". Approved, the invoice reads **Paid from statement**, or part paid with the rest on the next statement. An invoice still owing 2 months after its billing date goes back to the bank debit after the usual notice, and you get the task **Invoice ... back to the bank debit**.

### The flat-rate agreements
An owner whose every car is on a flat monthly payment signs the **Flat-Rate Vehicle Enrollment Agreement** instead of the standard one (the Title-Holding and Lease Agreement and Forms A to D are the same). The owner''s page says which set applies. When the pay model changes, the signed Enrollment Agreement ends and the owner signs the new one in the owner portal; changed back before signing, the signed one is in force again. The lawyer approved the flat-rate set: Program settings > **Flat-rate agreements awaiting lawyer OK** is off, and is turned on only to mark a new text still under review. Owners can sign either way.

## How it''s paid: bank debit or deducted from payouts

Every owner invoice is paid one of two ways: **Bank debit on the 15th**, or **Deduct from payouts** (taken from the owner''s monthly payouts until paid, never debited).

1. On an invoice, **How it''s paid**, **Change**. A draft changed to Deduct from payouts is issued without the debit email.
2. Each monthly statement deducts as much as the payout allows and shows it to the owner as a deduction; the rest waits for the next statement. The invoice screen shows what was deducted and what is left.
3. For the first and last month, choose **Deduct from payouts** on the Terms tab (or at approval).
4. On the Terms tab, **Charge the agreed one-off fees** makes one invoice for a car from the one-off fees agreed on the owner''s terms (all, or the ones you name), deducted from payouts or debited.

## Referral links between owners (release 28)

When one owner referred another, open the referrer''s **Terms** tab, **Referral links**, **This owner referred another owner**: choose the owner referred and the share in basis points (1000 = 10 points of the revenue the management fee is taken from). Set the referred owner''s own fee on their Terms as usual (for example a 40% management fee and $350 a month per car). Every statement of the referrer then has a **Referral share** line per referred car; it is paid from CarmaCars'' share, never the referred owner''s payout. With **sees the cars** on, the referrer finds **Cars you referred** in their owner portal: bookings, use and revenue, read only, without the other owner''s details. **End** stops the link; shares already earned are still paid.

## Statement periods (release 35)

Statements run from the 8th of one month to the 7th of the next, and the payout on the 10th covers them. A rental that crosses the cutoff, or a long weekly or biweekly rental, is paid for the days inside each period, never twice. Each statement lists amounts still uncollected from the renter separately; they are paid on the statement after they are collected.

## The owner forecast (release 48)

Each owner sees a **Forecast** on their Home: the next 12 months of each car, projected occupancy and projected owner revenue (before fees). Open an owner in **Owners**: the **Overview** shows the same **Forecast**.

1. Every car starts from the GTA seasonal curve: **Settings** > **Program settings**, **Owner forecast: the GTA seasonal curve** (a factor for each month, jan to dec, 1.00 is an average month) and **Owner forecast: the occupancy of an average month** (60% by default). A month''s curve is the average month times its factor.
2. Once a car has 3 full months on the program, its own occupancy is blended in: its own level (each month''s occupancy divided by that month''s factor) times the month''s factor, weighted half after 3 months, two thirds after 6, four fifths after 12. The season always stays in.
3. Bookings hidden from the owner (an insurer replacement hidden from them, or one never shown), test bookings and the owner''s own trips are not counted.
4. Projected owner revenue: occupancy times the days of the month times the car''s owner revenue per booked day, from its own statements of the last 12 months, else its daily rate less the Revenue Share.

Every owner statement (the owner''s page, yours and the PDF) has a **Forecast** line: next month against the statement''s month, higher or lower, by how many points and about how much owner revenue, and why (the season).

> Tip: Change a factor when the season moves (a big event, a new airport route): every owner''s forecast follows on their next visit.

## Owner-use charges (release 48)

1. The charges of a booking an owner makes of their own car (for themselves or for someone else) are billed to the owner by themselves: damage up to the deductible, tickets, tolls, fuel, kilometres, cleaning, smoking, a late return and the other fees. Add them as on any rental (the return, the Money tab); a fee that needs evidence waits for it, as always.
2. Nothing goes on a renter statement. About 15 minutes after a charge is ready it is put on an owner invoice titled "Charges on your booking", issued and due the same day.
3. It is collected in this order: an Airwallex bank debit started the same day (not the 15th); with no debit, the owner''s card on file, charged by an Admin with **Charge the card** on the To do in **Today** (or **Charge the card on file** on the invoice page), once; with neither, or when the charge fails, the owner gets the invoice with the pay link and reminders every 2 days.
4. An invoice still unpaid after 7 days, or at the statement cut-off (the 7th) if that comes first, is deducted from the owner''s next statement.
5. The owner gets an email and an alert at each step, listing each charge with its evidence. A failed charge also alerts Admins.
6. The booking''s **Money** tab shows **Charges billed to the owner**: the charges waiting for evidence, and each invoice with what is open, how it is being collected and the day it would be deducted from the statement.
7. The days are in **Settings** > **Program settings** > **Owner-use charges and the Late Fee on unpaid insurance**.

## Late Fee on unpaid insurance (release 48)

1. An owner''s Late Fee on insurance is 5% of the unpaid insurance of the invoice (it was $50 per vehicle). It is added once, as its own line, when the debit of the 15th fails or the invoice is unpaid the day after its due date.
2. The fee carries HST by default (it is a penalty, not insurance; insurance itself has none). Ask the accountant; the switch is in Program settings.
3. The unpaid insurance and the fee are deducted from the owner''s next statement by themselves, as two lines: the invoice, and "Late Fee, invoice INV-n".
4. The owner is reminded 3 days before the due date and told when the fee is added. An invoice with no insurance on it keeps the flat Late Fee.
5. The updated owner agreement (4.4 and Schedule B) is published for owners to accept (it is listed with the other terms under Settings), without signing again.

## Finance dashboard and the bank (release 49)

**Company** > **Finance** (the first tab of Company; Finance has the same page under **Money** > **Finance**) is the money of the business on one page, read only: each figure opens the page where it is worked.

1. **Cash position**: the bank balance from the latest RBC import and **Free cash**: all of that less the deposits held as cash, the owner payouts due, the refunds owed and the HST owed. An account whose balance is more than a week old is marked: import this week''s download.
2. **Money in** and **Money out** for the month (Earlier month, Later month): rentals and charges taken, owner fees, insurers, tips (for the staff, never revenue); owner payouts due and paid on the 10th, commissions, expenses with HST and refunds.
3. **Held for others**: deposits held as cash (owed back unless applied), deposit holds on cards (not money in the bank), what is kept back for claims and tolls, and refunds owed.
4. **HST** for the quarter: collected (renters, owners, insurers) less paid (expenses, payouts to registered owners) is what is owed. An Insurance Fee never carries HST: a line that does is listed in red to correct.
5. **Renter balances overdue** (past the statement''s 7 days) and **Insurer invoices unpaid** by age (0 to 30, 31 to 60, 61 to 90, over 90 days).
6. **Twelve months**: money in, money out and net by month, beside the monthly statement''s net where one is built.

**Bank lines** is the reconciliation:

1. In RBC online banking open the account, **Download transactions**, CSV or OFX (OFX also has the balance), and drop the file on **Import from RBC online banking**. The file stays on your computer; only its lines are saved, with the last four digits of the account. Importing the same days again adds nothing. With a CSV, type the balance shown in online banking.
2. A line that fits exactly one record matches by itself: money in from a card payout, an e-Transfer, bank transfer or cheque recorded on a booking or owner invoice, or an insurer invoice; money out to an owner payout, a commission or referral partner payout, an expense or a refund sent by transfer.
3. **No match**: **Match** shows the records that fit (amount, and a date within a few days), nearest first: pick one. Nothing fits: record the payment, payout or expense first, then match. **Set aside** a bank fee or a transfer between CarmaCars accounts, saying what it is. **Undo** takes a reason.
4. A line with no match after two days is a To do for Finance and in the Finance morning email; matching it closes the To do. Every step is in the audit log.
', 'Owner money', 'Owner invoices (drafts, void and reissue, credit notes), the automatic debit, statements, payouts and the company statement.',
  'Owner fee invoices are issued on the notice day and debited on the 15th. Invoices of any amount are made by hand, as drafts first. Statements are built, approved and issued each month, and payouts follow.

## Owner invoices

**Money** > **Owner money**, the **Invoices** tab. Every owner invoice, drafts and voids included. The same list is on each owner''s and each application''s Invoices tab.

1. Filter by Drafts, Open, Partly paid, Paid, Failed, In arrears or Void, or search by invoice number or owner. Open an invoice to see everything about it.
2. **New invoice** makes an invoice of any amount for an owner''s car, for example a registration fee of $123.45.
3. The monthly run and tracker invoices: **Run the monthly invoices** issues the invoices for the 15th by hand, for a missed month (never twice); **Issue all tracker invoices** bills the Tracker Install for each car waiting for its tracker.

![](/guides/img/admin-14-owner-invoices-desktop-dc4ed1f1.jpg "desktop; size: 1440 1060; address: carmacars.ca/admin/invoices; pins: 1 83.3 22.4, 2 41.7 35.7, 3 29.0 43.4")

## Make, edit and issue an invoice

A new invoice is a draft: the owner sees nothing and it is never debited until you issue it.

1. Choose the car, a title (for example Registration fee) and, if you like, the due date (empty: 7 days after it is issued). Each line: the description, the quantity, the unit amount to the cent, HST on or off, and a note. **Add a line** for more.
2. **Save as draft** to come back to it, or **Save and issue** to send it now. On a draft''s page, **Issue and email** sends it.
3. Paid another way? Press **Already paid outside the platform** on the invoice: choose how (e-Transfer, cash, cheque, bank transfer or card outside the platform), the date and the reference. A draft is issued without the invoice email first, the payment is recorded, and the owner gets no email unless you tick **Email the owner a receipt**. To record a smaller or extra payment, press **Record payment**. The page lists the payments with their receipts, the automatic debits, the emails sent and the history.
4. **Resend email** sends the invoice again. **PDF** opens it as a PDF.

## Combine invoices into one

Each charge keeps its own invoice. A combined invoice lists an owner''s open invoices as one line each, so the owner pays one amount.

1. On the owner''s **Invoices** tab, press **Combine open invoices into one**. Every open and draft invoice with something owing goes on it. The owner sees nothing yet.
2. On the combined invoice, **Remove** takes a line off (that invoice stands alone again). **Issue to the owner (no email)** shows it in the owner''s portal and issues its drafts, without an email.
3. Paid by one e-Transfer? Press **Record a payment** on the combined invoice. It pays the oldest invoice first, then the next, with no receipt email. A payout deduction or a payment on one invoice also lowers what the combined invoice says is owing.
4. **Void** with a reason ends the combined invoice. Every invoice on it stands alone again, with what was paid on it kept.
5. Owners can combine their own open invoices too (Money > Invoices). Theirs is issued at once and they can split it again; one you made only you can void.

## Owner payout choice

An owner with open invoices chooses on their portal: take them off the payout (the default) or pay them first. The owner''s **Invoices** tab shows the choice.

1. Pay first: the statement leaves the invoices off, and the payout cannot be approved on the call while any of them is open. The refusal lists them.
2. To pay out now anyway, press **Deduct from the payout instead**. Draft statements are rebuilt with the invoices taken off; an approved statement''s payout can then be approved, and its invoices come off the next statement.
3. **Let the owner pay first** sets the other way for them.

## Correct an issued invoice

An issued invoice is never edited. You void it and issue a corrected one.

1. Press **Void**, write the reason (the owner reads it), keep Make a corrected invoice from it ticked, and press **Void the invoice**. Its scheduled debit is cancelled and the owner is told.
2. The corrected invoice opens as a draft with the same lines. Fix the amounts and press **Save and issue**.
3. Already paid? Void the payment first, or press **Credit note** for the amount to give back: it gets its own number and the owner sees it.

Invoices issued before October 20, 2026 at the old default (for example $904.00, or $1,017.00 when the Insurance Fee was $450.00) are not changed by themselves. Where an owner agreed another amount, void them and reissue at the agreed amount.

## The automatic debit

The debit runs by itself. Your job is to watch for payments the bank sends back and owners with no bank debit set up.

It runs only while **Owner bank debit on Airwallex** is on in Settings, Owner debits and statement emails. Off, no bank debit is sent and the Debits tab says Automatic debits are off. A renter''s debit card is a separate setting, Card types accepted.

:::flow
Notice day | Invoices issued, one notice per owner, 10 days before
Debit day | The 15th from 6:00: one debit per invoice
Cleared | The invoice is paid
Returned, insufficient funds | The Late Fee (5% of the unpaid insurance, plus HST) is added once; the same amount is tried again within 30 days
Returned for another reason | No retry and no Late Fee: the debit pauses and you get a task
:::

1. The tiles show the next debit day and notice day, scheduled, processing, cleared and returned debits.
2. How it runs explains the policy in words, read from Program settings.
3. Scheduled and processing lists each debit. **Pause** holds one (a reason is needed).
4. Owners lists each owner''s bank debit. Use **Pause**, **Resume**, **Send a notice now** or, with no bank debit set up, **Send the sign-up link**.

![](/guides/img/admin-15-owner-debits-desktop-f65f061a.jpg "desktop; size: 1440 920; address: carmacars.ca/admin/debits; pins: 1 21.8 21.7, 2 21.5 35.5, 3 91.5 75.4, 4 84.7 94.7")

5. Results: each debit, cleared or returned, with the bank''s reason.
6. Run log: each notice and debit run, with its counts.
7. Notices sent: who was told what, for which debit day.

![](/guides/img/admin-15-owner-debits-desktop-8d4682bc.jpg "desktop; size: 1230 520; address: carmacars.ca/admin/debits; pins: 5 11.0 14.4, 6 10.2 52.3, 7 15.4 89.8")

Insufficient funds: the Late Fee (5% of the unpaid insurance, plus HST; $50.00 on an invoice with no insurance) is added to that invoice once and collected with the owner''s next debit, and the original amount is tried again within 30 days, as section 4.4 of the Enrollment Agreement sets out. The retry is never more than the original amount. Returned again: the invoice is in arrears and you get a task. Any debit missed (returned for another reason, too late to retry, or a retry still waiting) comes off the owner''s next revenue statement by itself: when the statement is built, the invoice goes in arrears (a waiting retry is cancelled) and the statement deducts it. Nothing to do.

> Watch out: Returned for any other reason (account closed, payment stopped, no authorization): there is no retry and no Late Fee. The owner''s debit pauses, the owner gets an email asking them to fix the account or pay another way, and you get a task. A debit is never more than its notice said. An owner with no bank debit set up gets an email on the notice day and you get a task; nothing is debited for them.

## Before the debit day: the Debit preview

The top of the Debits tab shows the coming debit day.

1. **Debit preview** lists each owner with something to debit: the total, whether a bank debit is set up, whether the notice went, and each invoice in one line: the amount, the car, the fee (monthly fee, first and last month, tracker install, adjustment, late fee), the period and how it was worked out, such as "prorated: 20 of 30 days". The line opens the invoice.
2. Something looks wrong? Press **Hold** beside the owner and give the reason. Nothing is debited for that owner until you press **Resume**.
3. **Fee check** compares the month''s invoices with each car''s signed terms: no monthly fee on a flat monthly payment, a Turo-Only car, a shareholder''s car or a company car, nothing before the Enrollment Date, and the amount the terms give. It changes nothing: void and reissue an invoice that does not match. Each production deploy prints the same check.

## When a debit can''t go ahead

You get one email: "Can''t collect $X from the owner: the reason". The reasons are the words of the owner guide: no bank debit set up, owner cancelled the debit at their bank, amount went up after the notice, the bank sent the payment back. The email lists each amount in one line and has one button that fixes it.

1. **Send the sign-up link** opens the Debits tab on that owner. Press **Send the sign-up link** again there: the owner gets the email to set up their bank debit.
2. **Send a new notice** opens the same place with **Send a new notice** for the new amount.
3. **Open the invoice** opens the invoice to record a payment made another way.

## Owner statements

**Money** > **Owner money**, the **Statements** tab

1. Press **Build all for a month** (or **Build one**).
2. Open each draft. Drafts update by themselves every 10 minutes (**Rebuild** does it at once). A clean draft approves itself on its payout date and its payout goes out once the owner''s profile, agreement and bank are done; a draft with a problem stays a draft with a To do: fix it, then **Approve**. An unpaid owner invoice the payout cannot cover shows as Still owed and comes off the next statement.
3. Press **Issue to the owner**. **Reissue** sends a corrected copy; **CSV** exports it.
4. **Every fee, booking by booking**, at the foot of a statement: each booking''s fees, payments and split, per car and in total, with **Download CSV** and **Download PDF**. A shareholder owner sees the same once the statement is approved.

![](/guides/img/admin-16-statements-desktop-43a313ea.jpg "desktop; size: 1440 400; address: carmacars.ca/admin/statements; pins: 1 79.9 27.3")

![An approved statement: the owner gets it by email with the PDF on the 10th, and payouts follow under Payouts.](/guides/img/admin-17-statement-desktop-106ee57f.jpg "desktop; size: 1440 520; address: carmacars.ca/admin/statements/2eedf660-50ce-4bd9-86d6-01bbe149c000; pins: 3 86.0 22.7")

## This run: every payout of the month

**Money** > **Owner money**, the **This run** tab. One table of every payout of the month being paid, read live from the statements, invoices and pay run; nothing on it is typed.

1. Each owner has a row, shareholders and owners with $0 included: what the cars earned, the unpaid balance brought forward, each invoice taken off (**More** shows the month it covers), other costs, what is carried to the next statement, what is paid, and its status with what it waits on.
2. Staff rows come from the pay run: gross, deductions, reimbursed and net.
3. Total to pay is the sum of the rows: exactly what the run sends.
4. While the run is held, nothing goes to Airwallex. Check the rows, then press **Approve this run**: every held statement is approved, its payout is made and the held staff pay is released.

## Staff commissions

**Money** > **Company**, the **Commissions** tab. The site approves a commission that meets the rules and pays it with the next payroll.

:::flow
Not earned yet | The rental is ahead, or not paid in full
Pending approval | Completed and paid in full; a Sales month once it has ended
Approved | By itself: rental returned, paid in full, no open dispute; the staff member is told
Paid | You recorded the payment; the staff member is told
Reversed | Cancelled, refunded or charged back; after payment it comes off the next payment
:::

1. By person shows each staff member''s month (Sales: rental days of 100 and the tier), what is not earned yet, pending approval, approved and paid.
2. Press **Approve** on a person or on one commission only when automatic pay is off (setting payroll_auto_approve).
3. Press **Record a payment**: choose how it was paid (e-Transfer, bank transfer, Wise, cash, the monthly pay statement or another way), the reference and the date.
4. **Prices to review** lists prices typed by hand; **Sourcing claims** lists staff who say they sourced a website request; **Payments made** lists each payment.
5. **Owner requests** lists the commission each salesperson asks for an owner they brought in: a flat amount, or a percent of the company''s share or of the cars'' rental revenue, for a number of months or for as long as the car is with us. Press **Approve**, **Change and approve** (your terms, with a note) or **Decline**. Nothing accrues before you approve. A flat amount is earned at the owner''s first paid rental, once; a percent on each paid rental of the owner''s cars in the time approved. Each then comes to the list above for approval.
6. Who sourced an owner: the owner''s page, **Sourced by**. Only an Admin changes it, with a reason. A waiting request of the person before is withdrawn; an approved one, with what it has not paid yet, goes to the new person.

|  | Commission |
| --- | --- |
| Sales | By rental days of the month: under 50 days 10%, from 50 days 15%, from 100 days 20%, on all that month''s rentals |
| An owner a salesperson brought in | The request you approved. A CarmaCars expense, never deducted before Owner Revenue; none on CarmaCars'', a partner''s or a shareholder''s cars |
| Field staff | 10% (also the field referral fee). Customer service, Fleet and Finance staff get no sales credit or commission, ever: their help is credited as Helped by on the booking and on their scorecard |
| Base | The rental charge before tax, after discounts, with late extra days; never delivery, kilometres, add-ons or anything else bought. Only a refund of the rental charge comes off |
| On the owner statement | An owner''s car: deducted with the kickbacks before Owner Revenue, its own line on the statement. A partner''s car: from CarmaCars'' commission. A CarmaCars-owned car: a CarmaCars expense |

> Tip: A commission that changes after an owner statement was built (a refund, or the month''s Sales tier) goes on the owner''s next statement as an adjustment line.

## Field pay

**Money** > **Company**, the **Field pay** tab. Field staff clock in and out on their phones (My hours); the pay of each month is worked out, checked and paid on the 10th of the next month by itself.

:::flow
Clocked in and out | Field staff press Clock in and Clock out; Fleet or you fix a forgotten clock-out
Pay run ready on the 10th | Hours times the hourly rate, plus the approved commissions and reimbursements; the site checks every line
Approved | The figures are frozen, the period''s hours are locked, the statements are numbered
Paid | Airwallex paid their bank account, or you recorded how you paid; they get their statement by email
:::

1. The tab **Pay run** shows the month before (a pay period is a calendar month). **Earlier period** and **Later period** move between months.
2. On the 10th (Settings > Program, payroll_pay_day) the run of the month before is made, checked and approved by itself (setting payroll_auto_approve). A line that fails a check is held alone, with one To do that says why; it closes and the pay goes out once the line is right. Only when the site could not approve the run do you get the To do Approve the staff payroll. **Start the payroll** makes it earlier once the month has ended: one line for each person with hours times their hourly rate, plus the staff commissions and referral fees approved by the time it is worked out (see Staff commissions). **Refresh the figures** takes in a change made since.
3. Press **Approve**. The month''s hours are locked, each line gets a statement number and the figures are frozen. A line to a Canadian bank account is sent by Airwallex that day, as the staff member entered it; a Canadian-dollar line without a bank account waits, the person gets an email and a card on their portal asking for one, and their pay goes out by itself the moment they save it. Only a line in another currency goes on the To do Pay overseas staff. Someone still clocked in from that month is left out, and you get a To do: set when they finished under **Hours** and their pay is added and sent by itself. **Withdraw** takes an approved run back while no payment is recorded.
4. Press **Record payment** on a line you paid by hand: choose e-Transfer, bank transfer or cash, the reference (not needed for cash) and the date. The commissions and reimbursements in the line are marked paid and the person gets their pay statement by email (**Send again** repeats it). The statement''s number opens its PDF; **CSV** gives the run for your accountant.
5. **Hours** lists everyone''s shifts of the period. **Add hours** enters a shift for someone who forgot to clock in, **Change** fixes one and **Remove** takes one out. Each needs a reason and is kept in a log. Fleet does the same under Field hours but sees no pay.
6. **Hourly rates** shows each person''s rate: CA$18.00 an hour unless you give them their own with **Set the rate** (a reason is needed). A pay run keeps the rate it was started with.

|  | Field pay |
| --- | --- |
| Overtime | Off. Settings > Program, Field pay: pay overtime, after 44 hours in a week, at 150% of the rate |
| Vacation pay | Employees get 4% of their wages, overtime and commissions on each pay (Settings > Program, Field pay can raise it) |
| Deductions | Staff who work in person in Ontario (field staff and in-person Sales) are employees: CPP, EI and income tax come off each pay by the CRA''s formulas, and Net pay is what is sent. Overseas staff are contractors: nothing comes off. Reimbursements are never taxed |
| The CRA | A To do each month gives the amount to pay the CRA by the 15th (deductions plus the employer''s CPP and EI). To dos also ask for the payroll account, a Record of Employment when an employee leaves, and the T4s in February. Paid in the year, by employee, on the Payroll page has the totals |
| Commissions that net to nothing | A person whose approved commissions add up to nothing or less (a clawback) is not paid them this period: they carry to the next |

> Tip: A shift of more than 16 hours (a setting) is refused, and so are hours that overlap another shift of the same person. The field staff member sees their hours and statements under My hours on their phone.

## Company model

Money > **Company model** is the CarmaCars model workbook, live: the actuals, the forecast and the pro forma on one page. Admins only (not Finance). Never share it: investors have their own sheets in the investor portal.

1. **Forecast**: the latest actual month, the EBITDA break-even month, the next 12 months'' EBITDA and the lowest cash, a chart of EBITDA and cash, and 36 months marked A (actual) or F (forecast): cars, utilization, revenue per rented day, revenue, costs, EBITDA, investor returns, tax and cash.
2. **Actuals**: filled in by themselves every hour from the bookings, payments, payouts, expenses and investments. Rental earned is spread over each rental''s days (before HST, insurer-billed and renter-billed apart, placeholders left out), with fees by kind, cash received by method, rentals and rented days, owner and partner shares, commissions, kickbacks, expenses by category and investor payouts. **Refresh actuals now** recomputes them at once.
3. **Pro forma 5 years**: each year''s income statement, cash flow and key figures.
4. **Assumptions**: growth, the utilization ramp, rates, monthly costs, hires, planned capital raises, the fleet insurance premium and tax. Press **Save the assumptions**; the forecast, the pro forma and the download use them at once. A field marked "From the actuals" left blank uses the latest complete month.
5. **Download as Excel**: the full internal workbook with live formulas and the current actuals.

> Tip: Enter the fleet insurance premium under Assumptions; until then it counts as $0 and profit is overstated. Enter each month''s costs in Money > Expenses: a cost line with nothing entered for an actual month uses the assumption, marked est.

## Payroll for everyone (release 35)

**Money** > **Payroll** is one run a month for the field staff (hours), customer service, Fleet and Finance (salary) and everyone''s approved commissions and reimbursements, Sales included.

1. A salaried person is paid their monthly salary, for the days they were employed in the month. A US-dollar salary has its own line, paid by hand (OnlineJobs); that person''s Canadian-dollar commissions and reimbursements are a second line. The salary is their own (**Set the salary**, with a reason), else the monthly pay they were hired at, else their role''s (Program settings, va_salary_defaults), in US dollars unless set otherwise.
2. It is ready on the 10th with a To do for you. Finance can add a bonus or deduction (**Add a bonus or deduction**, with the reason) before you approve, or prepare it earlier with **Start the payroll** and **Send for approval**.
3. You press **Approve**: Airwallex sends the lines to Canadian bank accounts. For the rest, pay as the To do lists, then **Record all payments** (one method and reference; each stub number is added to it) or **Record payment** line by line. Each person gets their stub by email and in their portal.
4. A line marked **Held** is for a Field, customer service, Fleet or Finance person who has not passed the whole academy: **Record payment** is not offered, and **Record all payments** skips it and tells the person. It is never lost: the first **Record all payments** after they pass, pays it in full and notes the release on the line. **Commission held** beside **To pay** means only the commission, bonuses and referral fees wait (for anyone mid-academy); a commission payout to them is refused with the reason. Program settings, **Academy: hold pay for hours**, turns the hours part off.

> Tip: Admin > Team also has **Schedules** (each role''s days and hours, anyone''s own, who is late today) and **KPIs** (every staff member''s KPIs for a week against the targets in Program settings).

> Good to know: The townhall page: pick the craziest story, enter the week''s social media figures, add the recording link, and mark anyone present or absent. Staff who miss two townhalls in a row are locked until you press **Unlock** on the staff list.

> Good to know: Meetings, on the townhall page, lists the last eight townhalls and the next four. A townhall nobody attended is recorded as not held and counts nobody absent. **This townhall did not happen** does the same for a past one (its absences and alerts are cleared, and a lockout it caused is lifted). **Cancel this townhall** on an upcoming one sends no reminders for it; **Put it back on** undoes that.

> Good to know: Each renter and lead shows an Intent card (hot, warm or cold, with the budget, car, length, dates, urgency, delivery and coverage they mentioned). The live map shows it on each pin. Rules fill the gaps; there is no AI top-up.

> Good to know: Investors see Search traction under the deck: Google clicks and impressions of the last 28 days, indexed pages and the weekly trend. Type the indexed pages from Search Console on the investor deck page under Investors (no API exists for it).

## Company statements

**Money** > **Company**, the **Monthly statements** tab: CarmaCars'' own monthly statement, in twelve sections.

1. Choose the month. The tiles show revenue, fees, refunds, expenses and the company net.
2. Switch between Total, Per owner and Per vehicle.
3. Download **PDF**, **PDF by owner** or **PDF by vehicle**, or press **Email me the PDFs**.
4. **Finalize** freezes the month. **Rebuild** works until then.

![](/guides/img/admin-18-company-statements-desktop-8e2738ed.jpg "desktop; size: 1440 760; address: carmacars.ca/admin/reports; pins: 1 20.8 28.0, 2 19.4 59.3, 3 77.1 15.5, 4 46.9 15.5")

### Fees taken from the revenue statement
On an owner''s page, the **Fees** button sets **How fees are paid**: **Bank debit** (the default) or **Take from revenue statement**. Taken from the statement, the owner''s invoices (not the upfront one) are not debited: the next owner statement pays each one from the payout, as far as it goes, with the line "Invoice INV-..., paid from statement". Approved, the invoice reads **Paid from statement**, or part paid with the rest on the next statement. An invoice still owing 2 months after its billing date goes back to the bank debit after the usual notice, and you get the task **Invoice ... back to the bank debit**.

### The flat-rate agreements
An owner whose every car is on a flat monthly payment signs the **Flat-Rate Vehicle Enrollment Agreement** instead of the standard one (the Title-Holding and Lease Agreement and Forms A to D are the same). The owner''s page says which set applies. When the pay model changes, the signed Enrollment Agreement ends and the owner signs the new one in the owner portal; changed back before signing, the signed one is in force again. The lawyer approved the flat-rate set: Program settings > **Flat-rate agreements awaiting lawyer OK** is off, and is turned on only to mark a new text still under review. Owners can sign either way.

## How it''s paid: bank debit or deducted from payouts

Every owner invoice is paid one of two ways: **Bank debit on the 15th**, or **Deduct from payouts** (taken from the owner''s monthly payouts until paid, never debited).

1. On an invoice, **How it''s paid**, **Change**. A draft changed to Deduct from payouts is issued without the debit email.
2. Each monthly statement deducts as much as the payout allows and shows it to the owner as a deduction; the rest waits for the next statement. The invoice screen shows what was deducted and what is left.
3. For the first and last month, choose **Deduct from payouts** on the Terms tab (or at approval).
4. On the Terms tab, **Charge the agreed one-off fees** makes one invoice for a car from the one-off fees agreed on the owner''s terms (all, or the ones you name), deducted from payouts or debited.

## Referral links between owners (release 28)

When one owner referred another, open the referrer''s **Terms** tab, **Referral links**, **This owner referred another owner**: choose the owner referred and the share in basis points (1000 = 10 points of the revenue the management fee is taken from). Set the referred owner''s own fee on their Terms as usual (for example a 40% management fee and $350 a month per car). Every statement of the referrer then has a **Referral share** line per referred car; it is paid from CarmaCars'' share, never the referred owner''s payout. With **sees the cars** on, the referrer finds **Cars you referred** in their owner portal: bookings, use and revenue, read only, without the other owner''s details. **End** stops the link; shares already earned are still paid.

## Statement periods (release 35)

Statements run from the 8th of one month to the 7th of the next, and the payout on the 10th covers them. A rental that crosses the cutoff, or a long weekly or biweekly rental, is paid for the days inside each period, never twice. Each statement lists amounts still uncollected from the renter separately; they are paid on the statement after they are collected.

## The owner forecast (release 48)

Each owner sees a **Forecast** on their Home: the next 12 months of each car, projected occupancy and projected owner revenue (before fees). Open an owner in **Owners**: the **Overview** shows the same **Forecast**.

1. Every car starts from the GTA seasonal curve: **Settings** > **Program settings**, **Owner forecast: the GTA seasonal curve** (a factor for each month, jan to dec, 1.00 is an average month) and **Owner forecast: the occupancy of an average month** (60% by default). A month''s curve is the average month times its factor.
2. Once a car has 3 full months on the program, its own occupancy is blended in: its own level (each month''s occupancy divided by that month''s factor) times the month''s factor, weighted half after 3 months, two thirds after 6, four fifths after 12. The season always stays in.
3. Bookings hidden from the owner (an insurer replacement hidden from them, or one never shown), test bookings and the owner''s own trips are not counted.
4. Projected owner revenue: occupancy times the days of the month times the car''s owner revenue per booked day, from its own statements of the last 12 months, else its daily rate less the Revenue Share.

Every owner statement (the owner''s page, yours and the PDF) has a **Forecast** line: next month against the statement''s month, higher or lower, by how many points and about how much owner revenue, and why (the season).

> Tip: Change a factor when the season moves (a big event, a new airport route): every owner''s forecast follows on their next visit.

## Owner-use charges (release 48)

1. The charges of a booking an owner makes of their own car (for themselves or for someone else) are billed to the owner by themselves: damage up to the deductible, tickets, tolls, fuel, kilometres, cleaning, smoking, a late return and the other fees. Add them as on any rental (the return, the Money tab); a fee that needs evidence waits for it, as always.
2. Nothing goes on a renter statement. About 15 minutes after a charge is ready it is put on an owner invoice titled "Charges on your booking", issued and due the same day.
3. It is collected in this order: an Airwallex bank debit started the same day (not the 15th); with no debit, the owner''s card on file, charged by an Admin with **Charge the card** on the To do in **Today** (or **Charge the card on file** on the invoice page), once; with neither, or when the charge fails, the owner gets the invoice with the pay link and reminders every 2 days.
4. An invoice still unpaid after 7 days, or at the statement cut-off (the 7th) if that comes first, is deducted from the owner''s next statement.
5. The owner gets an email and an alert at each step, listing each charge with its evidence. A failed charge also alerts Admins.
6. The booking''s **Money** tab shows **Charges billed to the owner**: the charges waiting for evidence, and each invoice with what is open, how it is being collected and the day it would be deducted from the statement.
7. The days are in **Settings** > **Program settings** > **Owner-use charges and the Late Fee on unpaid insurance**.

## Late Fee on unpaid insurance (release 48)

1. An owner''s Late Fee on insurance is 5% of the unpaid insurance of the invoice (it was $50 per vehicle). It is added once, as its own line, when the debit of the 15th fails or the invoice is unpaid the day after its due date.
2. The fee carries HST by default (it is a penalty, not insurance; insurance itself has none). Ask the accountant; the switch is in Program settings.
3. The unpaid insurance and the fee are deducted from the owner''s next statement by themselves, as two lines: the invoice, and "Late Fee, invoice INV-n".
4. The owner is reminded 3 days before the due date and told when the fee is added. An invoice with no insurance on it keeps the flat Late Fee.
5. The updated owner agreement (4.4 and Schedule B) is published for owners to accept (it is listed with the other terms under Settings), without signing again.

## Finance dashboard and the bank (release 49)

**Company** > **Finance** (the first tab of Company; Finance has the same page under **Money** > **Finance**) is the money of the business on one page, read only: each figure opens the page where it is worked.

1. **Cash position**: the bank balance from the latest RBC import and **Free cash**: all of that less the deposits held as cash, the owner payouts due, the refunds owed and the HST owed. An account whose balance is more than a week old is marked: import this week''s download.
2. **Money in** and **Money out** for the month (Earlier month, Later month): rentals and charges taken, owner fees, insurers, tips (for the staff, never revenue); owner payouts due and paid on the 10th, commissions, expenses with HST and refunds.
3. **Held for others**: deposits held as cash (owed back unless applied), deposit holds on cards (not money in the bank), what is kept back for claims and tolls, and refunds owed.
4. **HST** for the quarter: collected (renters, owners, insurers) less paid (expenses, payouts to registered owners) is what is owed. An Insurance Fee never carries HST: a line that does is listed in red to correct.
5. **Renter balances overdue** (past the statement''s 7 days) and **Insurer invoices unpaid** by age (0 to 30, 31 to 60, 61 to 90, over 90 days).
6. **Twelve months**: money in, money out and net by month, beside the monthly statement''s net where one is built.

**Bank lines** is the reconciliation:

1. In RBC online banking open the account, **Download transactions**, CSV or OFX (OFX also has the balance), and drop the file on **Import from RBC online banking**. The file stays on your computer; only its lines are saved, with the last four digits of the account. Importing the same days again adds nothing. With a CSV, type the balance shown in online banking.
2. A line that fits exactly one record matches by itself: money in from a card payout, an e-Transfer, bank transfer or cheque recorded on a booking or owner invoice, or an insurer invoice; money out to an owner payout, a commission or referral partner payout, an expense or a refund sent by transfer.
3. **No match**: **Match** shows the records that fit (amount, and a date within a few days), nearest first: pick one. Nothing fits: record the payment, payout or expense first, then match. **Set aside** a bank fee or a transfer between CarmaCars accounts, saying what it is. **Undo** takes a reason.
4. A line with no match after two days is a To do for Finance and in the Finance morning email; matching it closes the To do. Every step is in the audit log.
',
  '<p class="gd-p">Owner fee invoices are issued on the notice day and debited on the 15th. Invoices of any amount are made by hand, as drafts first. Statements are built, approved and issued each month, and payouts follow.</p><section class="gd-task" id="owner-money-owner-invoices" data-gd-task><h2 class="gd-h2">Owner invoices</h2><p class="gd-p"><b class="gd-ui">Money</b> &gt; <b class="gd-ui">Owner money</b>, the <b class="gd-ui">Invoices</b> tab. Every owner invoice, drafts and voids included. The same list is on each owner&#39;s and each application&#39;s Invoices tab.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Filter by Drafts, Open, Partly paid, Paid, Failed, In arrears or Void, or search by invoice number or owner. Open an invoice to see everything about it.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">New invoice</b> makes an invoice of any amount for an owner&#39;s car, for example a registration fee of $123.45.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The monthly run and tracker invoices: <b class="gd-ui">Run the monthly invoices</b> issues the invoices for the 15th by hand, for a missed month (never twice); <b class="gd-ui">Issue all tracker invoices</b> bills the Tracker Install for each car waiting for its tracker.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/invoices</span></div><div class="gd-imgwrap" style="aspect-ratio:1440/1060"><img src="/guides/img/admin-14-owner-invoices-desktop-dc4ed1f1.jpg" alt="" loading="lazy" decoding="async" width="1440" height="1060"><span class="gd-pin" style="left:83.3%;top:22.4%" aria-hidden="true">1</span><span class="gd-pin" style="left:41.7%;top:35.7%" aria-hidden="true">2</span><span class="gd-pin" style="left:29%;top:43.4%" aria-hidden="true">3</span></div></div></figure></div></section><section class="gd-task" id="owner-money-make-edit-and-issue-an-invoice" data-gd-task><h2 class="gd-h2">Make, edit and issue an invoice</h2><p class="gd-p">A new invoice is a draft: the owner sees nothing and it is never debited until you issue it.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Choose the car, a title (for example Registration fee) and, if you like, the due date (empty: 7 days after it is issued). Each line: the description, the quantity, the unit amount to the cent, HST on or off, and a note. <b class="gd-ui">Add a line</b> for more.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Save as draft</b> to come back to it, or <b class="gd-ui">Save and issue</b> to send it now. On a draft&#39;s page, <b class="gd-ui">Issue and email</b> sends it.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Paid another way? Press <b class="gd-ui">Already paid outside the platform</b> on the invoice: choose how (e-Transfer, cash, cheque, bank transfer or card outside the platform), the date and the reference. A draft is issued without the invoice email first, the payment is recorded, and the owner gets no email unless you tick <b class="gd-ui">Email the owner a receipt</b>. To record a smaller or extra payment, press <b class="gd-ui">Record payment</b>. The page lists the payments with their receipts, the automatic debits, the emails sent and the history.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Resend email</b> sends the invoice again. <b class="gd-ui">PDF</b> opens it as a PDF.</div></li></ol></div></section><section class="gd-task" id="owner-money-combine-invoices-into-one" data-gd-task><h2 class="gd-h2">Combine invoices into one</h2><p class="gd-p">Each charge keeps its own invoice. A combined invoice lists an owner&#39;s open invoices as one line each, so the owner pays one amount.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">On the owner&#39;s <b class="gd-ui">Invoices</b> tab, press <b class="gd-ui">Combine open invoices into one</b>. Every open and draft invoice with something owing goes on it. The owner sees nothing yet.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">On the combined invoice, <b class="gd-ui">Remove</b> takes a line off (that invoice stands alone again). <b class="gd-ui">Issue to the owner (no email)</b> shows it in the owner&#39;s portal and issues its drafts, without an email.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Paid by one e-Transfer? Press <b class="gd-ui">Record a payment</b> on the combined invoice. It pays the oldest invoice first, then the next, with no receipt email. A payout deduction or a payment on one invoice also lowers what the combined invoice says is owing.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Void</b> with a reason ends the combined invoice. Every invoice on it stands alone again, with what was paid on it kept.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Owners can combine their own open invoices too (Money &gt; Invoices). Theirs is issued at once and they can split it again; one you made only you can void.</div></li></ol></div></section><section class="gd-task" id="owner-money-owner-payout-choice" data-gd-task><h2 class="gd-h2">Owner payout choice</h2><p class="gd-p">An owner with open invoices chooses on their portal: take them off the payout (the default) or pay them first. The owner&#39;s <b class="gd-ui">Invoices</b> tab shows the choice.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Pay first: the statement leaves the invoices off, and the payout cannot be approved on the call while any of them is open. The refusal lists them.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">To pay out now anyway, press <b class="gd-ui">Deduct from the payout instead</b>. Draft statements are rebuilt with the invoices taken off; an approved statement&#39;s payout can then be approved, and its invoices come off the next statement.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Let the owner pay first</b> sets the other way for them.</div></li></ol></div></section><section class="gd-task" id="owner-money-correct-an-issued-invoice" data-gd-task><h2 class="gd-h2">Correct an issued invoice</h2><p class="gd-p">An issued invoice is never edited. You void it and issue a corrected one.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press <b class="gd-ui">Void</b>, write the reason (the owner reads it), keep Make a corrected invoice from it ticked, and press <b class="gd-ui">Void the invoice</b>. Its scheduled debit is cancelled and the owner is told.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The corrected invoice opens as a draft with the same lines. Fix the amounts and press <b class="gd-ui">Save and issue</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Already paid? Void the payment first, or press <b class="gd-ui">Credit note</b> for the amount to give back: it gets its own number and the owner sees it.</div></li></ol></div><p class="gd-p">Invoices issued before October 20, 2026 at the old default (for example $904.00, or $1,017.00 when the Insurance Fee was $450.00) are not changed by themselves. Where an owner agreed another amount, void them and reissue at the agreed amount.</p></section><section class="gd-task" id="owner-money-the-automatic-debit" data-gd-task><h2 class="gd-h2">The automatic debit</h2><p class="gd-p">The debit runs by itself. Your job is to watch for payments the bank sends back and owners with no bank debit set up.</p><p class="gd-p">It runs only while <b class="gd-ui">Owner bank debit on Airwallex</b> is on in Settings, Owner debits and statement emails. Off, no bank debit is sent and the Debits tab says Automatic debits are off. A renter&#39;s debit card is a separate setting, Card types accepted.</p><ol class="gd-flow"><li><b>1</b><span>Notice day</span><em>Invoices issued, one notice per owner, 10 days before</em></li><li><b>2</b><span>Debit day</span><em>The 15th from 6:00: one debit per invoice</em></li><li><b>3</b><span>Cleared</span><em>The invoice is paid</em></li><li><b>4</b><span>Returned, insufficient funds</span><em>The Late Fee (5% of the unpaid insurance, plus HST) is added once; the same amount is tried again within 30 days</em></li><li><b>5</b><span>Returned for another reason</span><em>No retry and no Late Fee: the debit pauses and you get a task</em></li></ol><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The tiles show the next debit day and notice day, scheduled, processing, cleared and returned debits.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">How it runs explains the policy in words, read from Program settings.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Scheduled and processing lists each debit. <b class="gd-ui">Pause</b> holds one (a reason is needed).</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Owners lists each owner&#39;s bank debit. Use <b class="gd-ui">Pause</b>, <b class="gd-ui">Resume</b>, <b class="gd-ui">Send a notice now</b> or, with no bank debit set up, <b class="gd-ui">Send the sign-up link</b>.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/debits</span></div><div class="gd-imgwrap" style="aspect-ratio:1440/920"><img src="/guides/img/admin-15-owner-debits-desktop-f65f061a.jpg" alt="" loading="lazy" decoding="async" width="1440" height="920"><span class="gd-pin" style="left:21.8%;top:21.7%" aria-hidden="true">1</span><span class="gd-pin" style="left:21.5%;top:35.5%" aria-hidden="true">2</span><span class="gd-pin" style="left:91.5%;top:75.4%" aria-hidden="true">3</span><span class="gd-pin" style="left:84.7%;top:94.7%" aria-hidden="true">4</span></div></div></figure></div><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol" start="5"><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Results: each debit, cleared or returned, with the bank&#39;s reason.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">Run log: each notice and debit run, with its counts.</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t">Notices sent: who was told what, for which debit day.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/debits</span></div><div class="gd-imgwrap" style="aspect-ratio:1230/520"><img src="/guides/img/admin-15-owner-debits-desktop-8d4682bc.jpg" alt="" loading="lazy" decoding="async" width="1230" height="520"><span class="gd-pin" style="left:11%;top:14.4%" aria-hidden="true">5</span><span class="gd-pin" style="left:10.2%;top:52.3%" aria-hidden="true">6</span><span class="gd-pin" style="left:15.4%;top:89.8%" aria-hidden="true">7</span></div></div></figure></div><p class="gd-p">Insufficient funds: the Late Fee (5% of the unpaid insurance, plus HST; $50.00 on an invoice with no insurance) is added to that invoice once and collected with the owner&#39;s next debit, and the original amount is tried again within 30 days, as section 4.4 of the Enrollment Agreement sets out. The retry is never more than the original amount. Returned again: the invoice is in arrears and you get a task. Any debit missed (returned for another reason, too late to retry, or a retry still waiting) comes off the owner&#39;s next revenue statement by itself: when the statement is built, the invoice goes in arrears (a waiting retry is cancelled) and the statement deducts it. Nothing to do.</p><aside class="gd-box gd-box--warn"><span class="gd-lbl">Watch out</span><div>Returned for any other reason (account closed, payment stopped, no authorization): there is no retry and no Late Fee. The owner&#39;s debit pauses, the owner gets an email asking them to fix the account or pay another way, and you get a task. A debit is never more than its notice said. An owner with no bank debit set up gets an email on the notice day and you get a task; nothing is debited for them.</div></aside></section><section class="gd-task" id="owner-money-before-the-debit-day-the-debit-preview" data-gd-task><h2 class="gd-h2">Before the debit day: the Debit preview</h2><p class="gd-p">The top of the Debits tab shows the coming debit day.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Debit preview</b> lists each owner with something to debit: the total, whether a bank debit is set up, whether the notice went, and each invoice in one line: the amount, the car, the fee (monthly fee, first and last month, tracker install, adjustment, late fee), the period and how it was worked out, such as &quot;prorated: 20 of 30 days&quot;. The line opens the invoice.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Something looks wrong? Press <b class="gd-ui">Hold</b> beside the owner and give the reason. Nothing is debited for that owner until you press <b class="gd-ui">Resume</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Fee check</b> compares the month&#39;s invoices with each car&#39;s signed terms: no monthly fee on a flat monthly payment, a Turo-Only car, a shareholder&#39;s car or a company car, nothing before the Enrollment Date, and the amount the terms give. It changes nothing: void and reissue an invoice that does not match. Each production deploy prints the same check.</div></li></ol></div></section><section class="gd-task" id="owner-money-when-a-debit-can-t-go-ahead" data-gd-task><h2 class="gd-h2">When a debit can&#39;t go ahead</h2><p class="gd-p">You get one email: &quot;Can&#39;t collect $X from the owner: the reason&quot;. The reasons are the words of the owner guide: no bank debit set up, owner cancelled the debit at their bank, amount went up after the notice, the bank sent the payment back. The email lists each amount in one line and has one button that fixes it.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Send the sign-up link</b> opens the Debits tab on that owner. Press <b class="gd-ui">Send the sign-up link</b> again there: the owner gets the email to set up their bank debit.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Send a new notice</b> opens the same place with <b class="gd-ui">Send a new notice</b> for the new amount.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Open the invoice</b> opens the invoice to record a payment made another way.</div></li></ol></div></section><section class="gd-task" id="owner-money-owner-statements" data-gd-task><h2 class="gd-h2">Owner statements</h2><p class="gd-p"><b class="gd-ui">Money</b> &gt; <b class="gd-ui">Owner money</b>, the <b class="gd-ui">Statements</b> tab</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press <b class="gd-ui">Build all for a month</b> (or <b class="gd-ui">Build one</b>).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Open each draft. Drafts update by themselves every 10 minutes (<b class="gd-ui">Rebuild</b> does it at once). A clean draft approves itself on its payout date and its payout goes out once the owner&#39;s profile, agreement and bank are done; a draft with a problem stays a draft with a To do: fix it, then <b class="gd-ui">Approve</b>. An unpaid owner invoice the payout cannot cover shows as Still owed and comes off the next statement.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Issue to the owner</b>. <b class="gd-ui">Reissue</b> sends a corrected copy; <b class="gd-ui">CSV</b> exports it.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Every fee, booking by booking</b>, at the foot of a statement: each booking&#39;s fees, payments and split, per car and in total, with <b class="gd-ui">Download CSV</b> and <b class="gd-ui">Download PDF</b>. A shareholder owner sees the same once the statement is approved.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/statements</span></div><div class="gd-imgwrap" style="aspect-ratio:1440/400"><img src="/guides/img/admin-16-statements-desktop-43a313ea.jpg" alt="" loading="lazy" decoding="async" width="1440" height="400"><span class="gd-pin" style="left:79.9%;top:27.3%" aria-hidden="true">1</span></div></div></figure></div><div class="gd-figblock"><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/statements/2eedf660-50ce-4bd9-86d6-01bbe149c000</span></div><div class="gd-imgwrap" style="aspect-ratio:1440/520"><img src="/guides/img/admin-17-statement-desktop-106ee57f.jpg" alt="An approved statement: the owner gets it by email with the PDF on the 10th, and payouts follow under Payouts." loading="lazy" decoding="async" width="1440" height="520"><span class="gd-pin" style="left:86%;top:22.7%" aria-hidden="true">3</span></div></div><figcaption>An approved statement: the owner gets it by email with the PDF on the 10th, and payouts follow under Payouts.</figcaption></figure></div></section><section class="gd-task" id="owner-money-this-run-every-payout-of-the-month" data-gd-task><h2 class="gd-h2">This run: every payout of the month</h2><p class="gd-p"><b class="gd-ui">Money</b> &gt; <b class="gd-ui">Owner money</b>, the <b class="gd-ui">This run</b> tab. One table of every payout of the month being paid, read live from the statements, invoices and pay run; nothing on it is typed.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Each owner has a row, shareholders and owners with $0 included: what the cars earned, the unpaid balance brought forward, each invoice taken off (<b class="gd-ui">More</b> shows the month it covers), other costs, what is carried to the next statement, what is paid, and its status with what it waits on.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Staff rows come from the pay run: gross, deductions, reimbursed and net.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Total to pay is the sum of the rows: exactly what the run sends.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">While the run is held, nothing goes to Airwallex. Check the rows, then press <b class="gd-ui">Approve this run</b>: every held statement is approved, its payout is made and the held staff pay is released.</div></li></ol></div></section><section class="gd-task" id="owner-money-staff-commissions" data-gd-task><h2 class="gd-h2">Staff commissions</h2><p class="gd-p"><b class="gd-ui">Money</b> &gt; <b class="gd-ui">Company</b>, the <b class="gd-ui">Commissions</b> tab. The site approves a commission that meets the rules and pays it with the next payroll.</p><ol class="gd-flow"><li><b>1</b><span>Not earned yet</span><em>The rental is ahead, or not paid in full</em></li><li><b>2</b><span>Pending approval</span><em>Completed and paid in full; a Sales month once it has ended</em></li><li><b>3</b><span>Approved</span><em>By itself: rental returned, paid in full, no open dispute; the staff member is told</em></li><li><b>4</b><span>Paid</span><em>You recorded the payment; the staff member is told</em></li><li><b>5</b><span>Reversed</span><em>Cancelled, refunded or charged back; after payment it comes off the next payment</em></li></ol><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">By person shows each staff member&#39;s month (Sales: rental days of 100 and the tier), what is not earned yet, pending approval, approved and paid.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Approve</b> on a person or on one commission only when automatic pay is off (setting payroll_auto_approve).</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Record a payment</b>: choose how it was paid (e-Transfer, bank transfer, Wise, cash, the monthly pay statement or another way), the reference and the date.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Prices to review</b> lists prices typed by hand; <b class="gd-ui">Sourcing claims</b> lists staff who say they sourced a website request; <b class="gd-ui">Payments made</b> lists each payment.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Owner requests</b> lists the commission each salesperson asks for an owner they brought in: a flat amount, or a percent of the company&#39;s share or of the cars&#39; rental revenue, for a number of months or for as long as the car is with us. Press <b class="gd-ui">Approve</b>, <b class="gd-ui">Change and approve</b> (your terms, with a note) or <b class="gd-ui">Decline</b>. Nothing accrues before you approve. A flat amount is earned at the owner&#39;s first paid rental, once; a percent on each paid rental of the owner&#39;s cars in the time approved. Each then comes to the list above for approval.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">Who sourced an owner: the owner&#39;s page, <b class="gd-ui">Sourced by</b>. Only an Admin changes it, with a reason. A waiting request of the person before is withdrawn; an approved one, with what it has not paid yet, goes to the new person.</div></li></ol></div><div class="gd-tablewrap" tabindex="0" role="region" aria-label="Table"><table class="gd-table"><thead><tr><th scope="col"></th><th scope="col">Commission</th></tr></thead><tbody><tr><td>Sales</td><td>By rental days of the month: under 50 days 10%, from 50 days 15%, from 100 days 20%, on all that month&#39;s rentals</td></tr><tr><td>An owner a salesperson brought in</td><td>The request you approved. A CarmaCars expense, never deducted before Owner Revenue; none on CarmaCars&#39;, a partner&#39;s or a shareholder&#39;s cars</td></tr><tr><td>Field staff</td><td>10% (also the field referral fee). Customer service, Fleet and Finance staff get no sales credit or commission, ever: their help is credited as Helped by on the booking and on their scorecard</td></tr><tr><td>Base</td><td>The rental charge before tax, after discounts, with late extra days; never delivery, kilometres, add-ons or anything else bought. Only a refund of the rental charge comes off</td></tr><tr><td>On the owner statement</td><td>An owner&#39;s car: deducted with the kickbacks before Owner Revenue, its own line on the statement. A partner&#39;s car: from CarmaCars&#39; commission. A CarmaCars-owned car: a CarmaCars expense</td></tr></tbody></table></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>A commission that changes after an owner statement was built (a refund, or the month&#39;s Sales tier) goes on the owner&#39;s next statement as an adjustment line.</div></aside></section><section class="gd-task" id="owner-money-field-pay" data-gd-task><h2 class="gd-h2">Field pay</h2><p class="gd-p"><b class="gd-ui">Money</b> &gt; <b class="gd-ui">Company</b>, the <b class="gd-ui">Field pay</b> tab. Field staff clock in and out on their phones (My hours); the pay of each month is worked out, checked and paid on the 10th of the next month by itself.</p><ol class="gd-flow"><li><b>1</b><span>Clocked in and out</span><em>Field staff press Clock in and Clock out; Fleet or you fix a forgotten clock-out</em></li><li><b>2</b><span>Pay run ready on the 10th</span><em>Hours times the hourly rate, plus the approved commissions and reimbursements; the site checks every line</em></li><li><b>3</b><span>Approved</span><em>The figures are frozen, the period&#39;s hours are locked, the statements are numbered</em></li><li><b>4</b><span>Paid</span><em>Airwallex paid their bank account, or you recorded how you paid; they get their statement by email</em></li></ol><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The tab <b class="gd-ui">Pay run</b> shows the month before (a pay period is a calendar month). <b class="gd-ui">Earlier period</b> and <b class="gd-ui">Later period</b> move between months.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">On the 10th (Settings &gt; Program, payroll_pay_day) the run of the month before is made, checked and approved by itself (setting payroll_auto_approve). A line that fails a check is held alone, with one To do that says why; it closes and the pay goes out once the line is right. Only when the site could not approve the run do you get the To do Approve the staff payroll. <b class="gd-ui">Start the payroll</b> makes it earlier once the month has ended: one line for each person with hours times their hourly rate, plus the staff commissions and referral fees approved by the time it is worked out (see Staff commissions). <b class="gd-ui">Refresh the figures</b> takes in a change made since.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Approve</b>. The month&#39;s hours are locked, each line gets a statement number and the figures are frozen. A line to a Canadian bank account is sent by Airwallex that day, as the staff member entered it; a Canadian-dollar line without a bank account waits, the person gets an email and a card on their portal asking for one, and their pay goes out by itself the moment they save it. Only a line in another currency goes on the To do Pay overseas staff. Someone still clocked in from that month is left out, and you get a To do: set when they finished under <b class="gd-ui">Hours</b> and their pay is added and sent by itself. <b class="gd-ui">Withdraw</b> takes an approved run back while no payment is recorded.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Press <b class="gd-ui">Record payment</b> on a line you paid by hand: choose e-Transfer, bank transfer or cash, the reference (not needed for cash) and the date. The commissions and reimbursements in the line are marked paid and the person gets their pay statement by email (<b class="gd-ui">Send again</b> repeats it). The statement&#39;s number opens its PDF; <b class="gd-ui">CSV</b> gives the run for your accountant.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Hours</b> lists everyone&#39;s shifts of the period. <b class="gd-ui">Add hours</b> enters a shift for someone who forgot to clock in, <b class="gd-ui">Change</b> fixes one and <b class="gd-ui">Remove</b> takes one out. Each needs a reason and is kept in a log. Fleet does the same under Field hours but sees no pay.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">Hourly rates</b> shows each person&#39;s rate: CA$18.00 an hour unless you give them their own with <b class="gd-ui">Set the rate</b> (a reason is needed). A pay run keeps the rate it was started with.</div></li></ol></div><div class="gd-tablewrap" tabindex="0" role="region" aria-label="Table"><table class="gd-table"><thead><tr><th scope="col"></th><th scope="col">Field pay</th></tr></thead><tbody><tr><td>Overtime</td><td>Off. Settings &gt; Program, Field pay: pay overtime, after 44 hours in a week, at 150% of the rate</td></tr><tr><td>Vacation pay</td><td>Employees get 4% of their wages, overtime and commissions on each pay (Settings &gt; Program, Field pay can raise it)</td></tr><tr><td>Deductions</td><td>Staff who work in person in Ontario (field staff and in-person Sales) are employees: CPP, EI and income tax come off each pay by the CRA&#39;s formulas, and Net pay is what is sent. Overseas staff are contractors: nothing comes off. Reimbursements are never taxed</td></tr><tr><td>The CRA</td><td>A To do each month gives the amount to pay the CRA by the 15th (deductions plus the employer&#39;s CPP and EI). To dos also ask for the payroll account, a Record of Employment when an employee leaves, and the T4s in February. Paid in the year, by employee, on the Payroll page has the totals</td></tr><tr><td>Commissions that net to nothing</td><td>A person whose approved commissions add up to nothing or less (a clawback) is not paid them this period: they carry to the next</td></tr></tbody></table></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>A shift of more than 16 hours (a setting) is refused, and so are hours that overlap another shift of the same person. The field staff member sees their hours and statements under My hours on their phone.</div></aside></section><section class="gd-task" id="owner-money-company-model" data-gd-task><h2 class="gd-h2">Company model</h2><p class="gd-p">Money &gt; <b class="gd-ui">Company model</b> is the CarmaCars model workbook, live: the actuals, the forecast and the pro forma on one page. Admins only (not Finance). Never share it: investors have their own sheets in the investor portal.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Forecast</b>: the latest actual month, the EBITDA break-even month, the next 12 months&#39; EBITDA and the lowest cash, a chart of EBITDA and cash, and 36 months marked A (actual) or F (forecast): cars, utilization, revenue per rented day, revenue, costs, EBITDA, investor returns, tax and cash.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Actuals</b>: filled in by themselves every hour from the bookings, payments, payouts, expenses and investments. Rental earned is spread over each rental&#39;s days (before HST, insurer-billed and renter-billed apart, placeholders left out), with fees by kind, cash received by method, rentals and rented days, owner and partner shares, commissions, kickbacks, expenses by category and investor payouts. <b class="gd-ui">Refresh actuals now</b> recomputes them at once.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Pro forma 5 years</b>: each year&#39;s income statement, cash flow and key figures.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Assumptions</b>: growth, the utilization ramp, rates, monthly costs, hires, planned capital raises, the fleet insurance premium and tax. Press <b class="gd-ui">Save the assumptions</b>; the forecast, the pro forma and the download use them at once. A field marked &quot;From the actuals&quot; left blank uses the latest complete month.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Download as Excel</b>: the full internal workbook with live formulas and the current actuals.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>Enter the fleet insurance premium under Assumptions; until then it counts as $0 and profit is overstated. Enter each month&#39;s costs in Money &gt; Expenses: a cost line with nothing entered for an actual month uses the assumption, marked est.</div></aside></section><section class="gd-task" id="owner-money-payroll-for-everyone-release-35" data-gd-task><h2 class="gd-h2">Payroll for everyone (release 35)</h2><p class="gd-p"><b class="gd-ui">Money</b> &gt; <b class="gd-ui">Payroll</b> is one run a month for the field staff (hours), customer service, Fleet and Finance (salary) and everyone&#39;s approved commissions and reimbursements, Sales included.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">A salaried person is paid their monthly salary, for the days they were employed in the month. A US-dollar salary has its own line, paid by hand (OnlineJobs); that person&#39;s Canadian-dollar commissions and reimbursements are a second line. The salary is their own (<b class="gd-ui">Set the salary</b>, with a reason), else the monthly pay they were hired at, else their role&#39;s (Program settings, va_salary_defaults), in US dollars unless set otherwise.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">It is ready on the 10th with a To do for you. Finance can add a bonus or deduction (<b class="gd-ui">Add a bonus or deduction</b>, with the reason) before you approve, or prepare it earlier with <b class="gd-ui">Start the payroll</b> and <b class="gd-ui">Send for approval</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">You press <b class="gd-ui">Approve</b>: Airwallex sends the lines to Canadian bank accounts. For the rest, pay as the To do lists, then <b class="gd-ui">Record all payments</b> (one method and reference; each stub number is added to it) or <b class="gd-ui">Record payment</b> line by line. Each person gets their stub by email and in their portal.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">A line marked <b class="gd-ui">Held</b> is for a Field, customer service, Fleet or Finance person who has not passed the whole academy: <b class="gd-ui">Record payment</b> is not offered, and <b class="gd-ui">Record all payments</b> skips it and tells the person. It is never lost: the first <b class="gd-ui">Record all payments</b> after they pass, pays it in full and notes the release on the line. <b class="gd-ui">Commission held</b> beside <b class="gd-ui">To pay</b> means only the commission, bonuses and referral fees wait (for anyone mid-academy); a commission payout to them is refused with the reason. Program settings, <b class="gd-ui">Academy: hold pay for hours</b>, turns the hours part off.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>Admin &gt; Team also has <b class="gd-ui">Schedules</b> (each role&#39;s days and hours, anyone&#39;s own, who is late today) and <b class="gd-ui">KPIs</b> (every staff member&#39;s KPIs for a week against the targets in Program settings).</div></aside><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>The townhall page: pick the craziest story, enter the week&#39;s social media figures, add the recording link, and mark anyone present or absent. Staff who miss two townhalls in a row are locked until you press <b class="gd-ui">Unlock</b> on the staff list.</div></aside><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Meetings, on the townhall page, lists the last eight townhalls and the next four. A townhall nobody attended is recorded as not held and counts nobody absent. <b class="gd-ui">This townhall did not happen</b> does the same for a past one (its absences and alerts are cleared, and a lockout it caused is lifted). <b class="gd-ui">Cancel this townhall</b> on an upcoming one sends no reminders for it; <b class="gd-ui">Put it back on</b> undoes that.</div></aside><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Each renter and lead shows an Intent card (hot, warm or cold, with the budget, car, length, dates, urgency, delivery and coverage they mentioned). The live map shows it on each pin. Rules fill the gaps; there is no AI top-up.</div></aside><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>Investors see Search traction under the deck: Google clicks and impressions of the last 28 days, indexed pages and the weekly trend. Type the indexed pages from Search Console on the investor deck page under Investors (no API exists for it).</div></aside></section><section class="gd-task" id="owner-money-company-statements" data-gd-task><h2 class="gd-h2">Company statements</h2><p class="gd-p"><b class="gd-ui">Money</b> &gt; <b class="gd-ui">Company</b>, the <b class="gd-ui">Monthly statements</b> tab: CarmaCars&#39; own monthly statement, in twelve sections.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Choose the month. The tiles show revenue, fees, refunds, expenses and the company net.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Switch between Total, Per owner and Per vehicle.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Download <b class="gd-ui">PDF</b>, <b class="gd-ui">PDF by owner</b> or <b class="gd-ui">PDF by vehicle</b>, or press <b class="gd-ui">Email me the PDFs</b>.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Finalize</b> freezes the month. <b class="gd-ui">Rebuild</b> works until then.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/reports</span></div><div class="gd-imgwrap" style="aspect-ratio:1440/760"><img src="/guides/img/admin-18-company-statements-desktop-8e2738ed.jpg" alt="" loading="lazy" decoding="async" width="1440" height="760"><span class="gd-pin" style="left:20.8%;top:28%" aria-hidden="true">1</span><span class="gd-pin" style="left:19.4%;top:59.3%" aria-hidden="true">2</span><span class="gd-pin" style="left:77.1%;top:15.5%" aria-hidden="true">3</span><span class="gd-pin" style="left:46.9%;top:15.5%" aria-hidden="true">4</span></div></div></figure></div><h3 class="gd-h3">Fees taken from the revenue statement</h3><p class="gd-p">On an owner&#39;s page, the <b class="gd-ui">Fees</b> button sets <b class="gd-ui">How fees are paid</b>: <b class="gd-ui">Bank debit</b> (the default) or <b class="gd-ui">Take from revenue statement</b>. Taken from the statement, the owner&#39;s invoices (not the upfront one) are not debited: the next owner statement pays each one from the payout, as far as it goes, with the line &quot;Invoice INV-..., paid from statement&quot;. Approved, the invoice reads <b class="gd-ui">Paid from statement</b>, or part paid with the rest on the next statement. An invoice still owing 2 months after its billing date goes back to the bank debit after the usual notice, and you get the task <b class="gd-ui">Invoice ... back to the bank debit</b>.</p><h3 class="gd-h3">The flat-rate agreements</h3><p class="gd-p">An owner whose every car is on a flat monthly payment signs the <b class="gd-ui">Flat-Rate Vehicle Enrollment Agreement</b> instead of the standard one (the Title-Holding and Lease Agreement and Forms A to D are the same). The owner&#39;s page says which set applies. When the pay model changes, the signed Enrollment Agreement ends and the owner signs the new one in the owner portal; changed back before signing, the signed one is in force again. The lawyer approved the flat-rate set: Program settings &gt; <b class="gd-ui">Flat-rate agreements awaiting lawyer OK</b> is off, and is turned on only to mark a new text still under review. Owners can sign either way.</p></section><section class="gd-task" id="owner-money-how-it-s-paid-bank-debit-or-deducted-from-payouts" data-gd-task><h2 class="gd-h2">How it&#39;s paid: bank debit or deducted from payouts</h2><p class="gd-p">Every owner invoice is paid one of two ways: <b class="gd-ui">Bank debit on the 15th</b>, or <b class="gd-ui">Deduct from payouts</b> (taken from the owner&#39;s monthly payouts until paid, never debited).</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">On an invoice, <b class="gd-ui">How it&#39;s paid</b>, <b class="gd-ui">Change</b>. A draft changed to Deduct from payouts is issued without the debit email.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Each monthly statement deducts as much as the payout allows and shows it to the owner as a deduction; the rest waits for the next statement. The invoice screen shows what was deducted and what is left.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">For the first and last month, choose <b class="gd-ui">Deduct from payouts</b> on the Terms tab (or at approval).</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">On the Terms tab, <b class="gd-ui">Charge the agreed one-off fees</b> makes one invoice for a car from the one-off fees agreed on the owner&#39;s terms (all, or the ones you name), deducted from payouts or debited.</div></li></ol></div></section><section class="gd-task" id="owner-money-referral-links-between-owners-release-28" data-gd-task><h2 class="gd-h2">Referral links between owners (release 28)</h2><p class="gd-p">When one owner referred another, open the referrer&#39;s <b class="gd-ui">Terms</b> tab, <b class="gd-ui">Referral links</b>, <b class="gd-ui">This owner referred another owner</b>: choose the owner referred and the share in basis points (1000 = 10 points of the revenue the management fee is taken from). Set the referred owner&#39;s own fee on their Terms as usual (for example a 40% management fee and $350 a month per car). Every statement of the referrer then has a <b class="gd-ui">Referral share</b> line per referred car; it is paid from CarmaCars&#39; share, never the referred owner&#39;s payout. With <b class="gd-ui">sees the cars</b> on, the referrer finds <b class="gd-ui">Cars you referred</b> in their owner portal: bookings, use and revenue, read only, without the other owner&#39;s details. <b class="gd-ui">End</b> stops the link; shares already earned are still paid.</p></section><section class="gd-task" id="owner-money-statement-periods-release-35" data-gd-task><h2 class="gd-h2">Statement periods (release 35)</h2><p class="gd-p">Statements run from the 8th of one month to the 7th of the next, and the payout on the 10th covers them. A rental that crosses the cutoff, or a long weekly or biweekly rental, is paid for the days inside each period, never twice. Each statement lists amounts still uncollected from the renter separately; they are paid on the statement after they are collected.</p></section><section class="gd-task" id="owner-money-the-owner-forecast-release-48" data-gd-task><h2 class="gd-h2">The owner forecast (release 48)</h2><p class="gd-p">Each owner sees a <b class="gd-ui">Forecast</b> on their Home: the next 12 months of each car, projected occupancy and projected owner revenue (before fees). Open an owner in <b class="gd-ui">Owners</b>: the <b class="gd-ui">Overview</b> shows the same <b class="gd-ui">Forecast</b>.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Every car starts from the GTA seasonal curve: <b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Program settings</b>, <b class="gd-ui">Owner forecast: the GTA seasonal curve</b> (a factor for each month, jan to dec, 1.00 is an average month) and <b class="gd-ui">Owner forecast: the occupancy of an average month</b> (60% by default). A month&#39;s curve is the average month times its factor.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Once a car has 3 full months on the program, its own occupancy is blended in: its own level (each month&#39;s occupancy divided by that month&#39;s factor) times the month&#39;s factor, weighted half after 3 months, two thirds after 6, four fifths after 12. The season always stays in.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Bookings hidden from the owner (an insurer replacement hidden from them, or one never shown), test bookings and the owner&#39;s own trips are not counted.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Projected owner revenue: occupancy times the days of the month times the car&#39;s owner revenue per booked day, from its own statements of the last 12 months, else its daily rate less the Revenue Share.</div></li></ol></div><p class="gd-p">Every owner statement (the owner&#39;s page, yours and the PDF) has a <b class="gd-ui">Forecast</b> line: next month against the statement&#39;s month, higher or lower, by how many points and about how much owner revenue, and why (the season).</p><aside class="gd-box"><span class="gd-lbl">Tip</span><div>Change a factor when the season moves (a big event, a new airport route): every owner&#39;s forecast follows on their next visit.</div></aside></section><section class="gd-task" id="owner-money-owner-use-charges-release-48" data-gd-task><h2 class="gd-h2">Owner-use charges (release 48)</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The charges of a booking an owner makes of their own car (for themselves or for someone else) are billed to the owner by themselves: damage up to the deductible, tickets, tolls, fuel, kilometres, cleaning, smoking, a late return and the other fees. Add them as on any rental (the return, the Money tab); a fee that needs evidence waits for it, as always.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Nothing goes on a renter statement. About 15 minutes after a charge is ready it is put on an owner invoice titled &quot;Charges on your booking&quot;, issued and due the same day.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">It is collected in this order: an Airwallex bank debit started the same day (not the 15th); with no debit, the owner&#39;s card on file, charged by an Admin with <b class="gd-ui">Charge the card</b> on the To do in <b class="gd-ui">Today</b> (or <b class="gd-ui">Charge the card on file</b> on the invoice page), once; with neither, or when the charge fails, the owner gets the invoice with the pay link and reminders every 2 days.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">An invoice still unpaid after 7 days, or at the statement cut-off (the 7th) if that comes first, is deducted from the owner&#39;s next statement.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">The owner gets an email and an alert at each step, listing each charge with its evidence. A failed charge also alerts Admins.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">The booking&#39;s <b class="gd-ui">Money</b> tab shows <b class="gd-ui">Charges billed to the owner</b>: the charges waiting for evidence, and each invoice with what is open, how it is being collected and the day it would be deducted from the statement.</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t">The days are in <b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Program settings</b> &gt; <b class="gd-ui">Owner-use charges and the Late Fee on unpaid insurance</b>.</div></li></ol></div></section><section class="gd-task" id="owner-money-late-fee-on-unpaid-insurance-release-48" data-gd-task><h2 class="gd-h2">Late Fee on unpaid insurance (release 48)</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">An owner&#39;s Late Fee on insurance is 5% of the unpaid insurance of the invoice (it was $50 per vehicle). It is added once, as its own line, when the debit of the 15th fails or the invoice is unpaid the day after its due date.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The fee carries HST by default (it is a penalty, not insurance; insurance itself has none). Ask the accountant; the switch is in Program settings.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The unpaid insurance and the fee are deducted from the owner&#39;s next statement by themselves, as two lines: the invoice, and &quot;Late Fee, invoice INV-n&quot;.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">The owner is reminded 3 days before the due date and told when the fee is added. An invoice with no insurance on it keeps the flat Late Fee.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">The updated owner agreement (4.4 and Schedule B) is published for owners to accept (it is listed with the other terms under Settings), without signing again.</div></li></ol></div></section><section class="gd-task" id="owner-money-finance-dashboard-and-the-bank-release-49" data-gd-task><h2 class="gd-h2">Finance dashboard and the bank (release 49)</h2><p class="gd-p"><b class="gd-ui">Company</b> &gt; <b class="gd-ui">Finance</b> (the first tab of Company; Finance has the same page under <b class="gd-ui">Money</b> &gt; <b class="gd-ui">Finance</b>) is the money of the business on one page, read only: each figure opens the page where it is worked.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Cash position</b>: the bank balance from the latest RBC import and <b class="gd-ui">Free cash</b>: all of that less the deposits held as cash, the owner payouts due, the refunds owed and the HST owed. An account whose balance is more than a week old is marked: import this week&#39;s download.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Money in</b> and <b class="gd-ui">Money out</b> for the month (Earlier month, Later month): rentals and charges taken, owner fees, insurers, tips (for the staff, never revenue); owner payouts due and paid on the 10th, commissions, expenses with HST and refunds.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Held for others</b>: deposits held as cash (owed back unless applied), deposit holds on cards (not money in the bank), what is kept back for claims and tolls, and refunds owed.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">HST</b> for the quarter: collected (renters, owners, insurers) less paid (expenses, payouts to registered owners) is what is owed. An Insurance Fee never carries HST: a line that does is listed in red to correct.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Renter balances overdue</b> (past the statement&#39;s 7 days) and <b class="gd-ui">Insurer invoices unpaid</b> by age (0 to 30, 31 to 60, 61 to 90, over 90 days).</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">Twelve months</b>: money in, money out and net by month, beside the monthly statement&#39;s net where one is built.</div></li></ol></div><p class="gd-p"><b class="gd-ui">Bank lines</b> is the reconciliation:</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">In RBC online banking open the account, <b class="gd-ui">Download transactions</b>, CSV or OFX (OFX also has the balance), and drop the file on <b class="gd-ui">Import from RBC online banking</b>. The file stays on your computer; only its lines are saved, with the last four digits of the account. Importing the same days again adds nothing. With a CSV, type the balance shown in online banking.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">A line that fits exactly one record matches by itself: money in from a card payout, an e-Transfer, bank transfer or cheque recorded on a booking or owner invoice, or an insurer invoice; money out to an owner payout, a commission or referral partner payout, an expense or a refund sent by transfer.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">No match</b>: <b class="gd-ui">Match</b> shows the records that fit (amount, and a date within a few days), nearest first: pick one. Nothing fits: record the payment, payout or expense first, then match. <b class="gd-ui">Set aside</b> a bank fee or a transfer between CarmaCars accounts, saying what it is. <b class="gd-ui">Undo</b> takes a reason.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">A line with no match after two days is a To do for Finance and in the Finance morning email; matching it closes the To do. Every step is in the audit log.</div></li></ol></div></section>');
-- GUIDES 7375 END
