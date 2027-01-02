-- 99: the Finance dashboard and the bank reconciliation (migration 3480; docs/finance/bank-data.md): each bank line once
-- (same file, overlapping files, twin lines), only the last four digits kept, auto-matching when exactly one record fits,
-- each record matched once, matching by hand, setting aside with a reason, To dos and the staff notice for lines still
-- unmatched, who may see and do it (Admin and Finance), and the dashboard's figures. Fixtures start with "x49"; addresses
-- are example.test, account numbers are made up.
select test.suite('99 r49 finance');
select test.mk_user('x49_admin', 'admin');
select test.mk_user('x49_fin', 'va', 'finance');
select test.mk_user('x49_cs', 'va', 'cs');
select test.mk_owner('x49_o');
create temp table x49_base as select app.finance_dashboard(test.id('x49_admin'), '{}') b;
grant all on x49_base to public;

-- what the lines will be: a Stripe payout in, an owner payout and an expense out
insert into payout_reconciliations (id, processor, processor_payout_ref, paid_on, amount_cents)
values (test.id('x49:po1'), 'stripe', 'po_x49_1', app.today() - 3, 152040), (test.id('x49:po2'), 'stripe', 'po_x49_2', app.today() - 3, 99999);
insert into payouts (id, payee_type, owner_id, kind, amount_cents, scheduled_for, status, approved_by, paid_at)
values (test.id('x49:pay1'), 'owner', test.id('owner:x49_o'), 'other', 64017, app.today() - 3, 'paid', test.id('x49_admin'), now() - interval '3 days');
insert into company_expenses (id, expense_on, category, description, amount_cents, hst_cents, created_by)
values (test.id('x49:exp1'), app.today() - 2, 'fleet_insurance', 'X49 test premium', 10000, 1300, test.id('x49_admin'));

create function test.x49_lines(p_extra boolean default false) returns jsonb language sql as $$
  select jsonb_agg(x) from (
    select jsonb_build_object('posted_on', app.today() - 3, 'amount_cents', 152040, 'description', 'STRIPE  PAYOUT') x
    union all select jsonb_build_object('posted_on', app.today() - 3, 'amount_cents', -64017, 'description', 'E-TRANSFER SENT X49 OWNER')
    union all select jsonb_build_object('posted_on', app.today() - 2, 'amount_cents', -11300, 'description', 'INSURER X49')
    union all select jsonb_build_object('posted_on', app.today() - 2, 'amount_cents', -600, 'description', 'MONTHLY FEE')
    union all select jsonb_build_object('posted_on', app.today() - 2, 'amount_cents', -600, 'description', 'MONTHLY FEE')
    union all select jsonb_build_object('posted_on', app.today() - 5, 'amount_cents', 4242, 'description', 'DEPOSIT X49 UNKNOWN', 'balance_cents', 1000000)
    union all select jsonb_build_object('posted_on', app.today() - 1, 'amount_cents', 777, 'description', 'INTEREST') where p_extra) q $$;
create function test.x49_import(p_by text, p_sha text, p_extra boolean default false) returns jsonb language sql as $$
  select app.bank_import(test.id(p_by), jsonb_build_object('account', jsonb_build_object('last4', '00102-9994567', 'hash', repeat('a', 64), 'currency', 'CAD'),
    'source', 'csv', 'file_name', 'x49.csv', 'file_sha256', p_sha, 'lines', test.x49_lines(p_extra))) $$;

-- who may import
select test.throws('customer service cannot import bank lines', $$select test.x49_import('x49_cs', repeat('1', 64))$$, 'Finance or an Admin');
select test.throws('an owner cannot import bank lines', $$select test.x49_import('x49_o', repeat('1', 64))$$);
create temp table x49_r as select test.x49_import('x49_fin', repeat('1', 64)) r1;
grant all on x49_r to public;
select test.eq('Finance imports: 6 lines, all new (the two identical fees are two lines)', (select (r1 ->> 'lines_new') || '/' || (r1 ->> 'lines_in') from x49_r), '6/6');
select test.eq('the Stripe payout, the owner payout and the expense match by themselves', (select r1 ->> 'lines_matched' from x49_r), '3');
select test.eq('only the last four digits of the account are kept', (select account_last4 || ':' || nickname from bank_accounts where account_hash = repeat('a', 64)), '4567:RBC CAD 4567');
select test.eq('the balance column of the newest line becomes the balance', (select balance_cents || ':' || source from bank_balances b join bank_accounts a on a.id = b.bank_account_id where a.account_hash = repeat('a', 64)), '1000000:csv');
select test.eq('the matches are the right records',
  (select string_agg(match_kind || '=' || matched_table, ',' order by match_kind) from bank_lines l join bank_accounts a on a.id = l.bank_account_id where a.account_hash = repeat('a', 64) and status = 'matched'),
  'expense=company_expenses,owner_payout=payouts,stripe_payout=payout_reconciliations');
select test.eq('the description is tidied', (select count(*) from bank_lines where description = 'STRIPE PAYOUT'), 1::bigint);

-- the same file again, then an overlapping download with one more day
select test.eq('the same file again is a repeat: nothing added', (select (test.x49_import('x49_fin', repeat('1', 64)) ->> 'repeat')), 'true');
alter table x49_r add column r2 jsonb, add column r3 jsonb;
update x49_r set r2 = test.x49_import('x49_admin', repeat('2', 64));
select test.eq('the same lines in another file add nothing (6 already in)', (select (r2 ->> 'lines_new') || '/' || (r2 ->> 'lines_duplicate') from x49_r), '0/6');
update x49_r set r3 = test.x49_import('x49_admin', repeat('3', 64), true);
select test.eq('an overlapping download adds only its new line', (select r3 ->> 'lines_new' from x49_r), '1');
select test.eq('one account for every import', (select count(*) from bank_accounts where account_hash = repeat('a', 64)), 1::bigint);
select test.throws('a line with no amount refuses the whole file', $$select app.bank_import(test.id('x49_fin'), jsonb_build_object('account', jsonb_build_object('last4', '4567', 'hash', repeat('a', 64)),
  'lines', jsonb_build_array(jsonb_build_object('posted_on', app.today(), 'amount_cents', 0))))$$, 'no date or no amount');
select test.throws('a line dated in the future is refused', $$select app.bank_import(test.id('x49_fin'), jsonb_build_object('account', jsonb_build_object('last4', '4567', 'hash', repeat('a', 64)),
  'lines', jsonb_build_array(jsonb_build_object('posted_on', app.today() + 10, 'amount_cents', 100))))$$, 'future');

-- matching by hand: the unknown deposit fits nothing; a second Stripe payout for the interest does
create temp table x49_l as select
  (select id from bank_lines where description = 'DEPOSIT X49 UNKNOWN') unknown,
  (select id from bank_lines where description = 'INTEREST') interest,
  (select id from bank_lines where description = 'MONTHLY FEE' order by created_at limit 1) fee;
grant all on x49_l to public;
select test.eq('nothing fits the unknown deposit', jsonb_array_length(app.bank_free_candidates((select unknown from x49_l))), 0);
insert into payout_reconciliations (id, processor, processor_payout_ref, paid_on, amount_cents) values (test.id('x49:po3'), 'stripe', 'po_x49_3', app.today() - 1, 777),
  (test.id('x49:po4'), 'stripe', 'po_x49_4', app.today() - 2, 777);
select test.eq('two Stripe payouts fit the interest line: it waits for a person', jsonb_array_length(app.bank_free_candidates((select interest from x49_l))), 2);
select test.throws('a record that does not fit is refused', format($$select app.bank_line_match(test.id('x49_fin'), jsonb_build_object('line', %L, 'pick', 'payout_reconciliations:' || test.id('x49:po2')))$$, (select interest from x49_l)), 'does not fit');
select test.throws('customer service cannot match', format($$select app.bank_line_match(test.id('x49_cs'), jsonb_build_object('line', %L, 'pick', 'payout_reconciliations:' || test.id('x49:po3')))$$, (select interest from x49_l)), 'Finance or an Admin');
select test.eq('Finance matches it to the one they pick', (app.bank_line_match(test.id('x49_fin'), jsonb_build_object('line', (select interest from x49_l), 'pick', 'payout_reconciliations:' || test.id('x49:po3'))) ->> 'status'), 'matched');
select test.throws('a record is matched to one line only', format($$update bank_lines set status = 'matched', match_kind = 'stripe_payout', matched_table = 'payout_reconciliations', matched_id = test.id('x49:po3') where id = %L$$, (select fee from x49_l)), 'bank_lines_target_once');
select test.throws('a matched line is not matched again', format($$select app.bank_line_match(test.id('x49_fin'), jsonb_build_object('line', %L, 'pick', 'payout_reconciliations:' || test.id('x49:po4')))$$, (select interest from x49_l)), 'already matched');
select test.throws('setting a line aside needs what it is', format($$select app.bank_line_match(test.id('x49_fin'), jsonb_build_object('line', %L, 'ignore', true))$$, (select fee from x49_l)), 'Say what the line is');
select test.eq('a bank fee is set aside with its reason', (app.bank_line_match(test.id('x49_fin'), jsonb_build_object('line', (select fee from x49_l), 'ignore', true, 'note', 'RBC monthly fee')) ->> 'status'), 'ignored');
select test.throws('undoing needs a reason', format($$select app.bank_line_match(test.id('x49_admin'), jsonb_build_object('line', %L, 'unmatch', true))$$, (select fee from x49_l)), 'why');
select test.eq('an Admin undoes it with a reason', (app.bank_line_match(test.id('x49_admin'), jsonb_build_object('line', (select fee from x49_l), 'unmatch', true, 'note', 'Not a fee')) ->> 'status'), 'unmatched');
select app.bank_unmatched_scan();
select test.ok('undone, it is a To do again', exists (select 1 from bank_lines l join tasks t on t.id = l.todo_task_id where l.id = (select fee from x49_l) and t.status = 'open'));
select test.ok('every step is in the audit log', (select count(*) from audit_log where action in ('bank_import', 'bank_line_match', 'bank_line_ignore', 'bank_line_unmatch') and actor_user_id in (test.id('x49_fin'), test.id('x49_admin'))) >= 6);

-- To dos and the staff notice: the unknown deposit (5 days old) is past the 2 days; the fees (2 days) too
select test.ok('the unknown line is a To do for Finance', exists (select 1 from bank_lines l join tasks t on t.id = l.todo_task_id
  where l.id = (select unknown from x49_l) and t.queue = 'finance' and t.task_type = 'bank_unmatched' and t.status = 'open'));
select test.ok('and the staff notice is raised once', (select count(*) from app_events where code = 'staff_bank_line_unmatched' and entity_id = (select unknown from x49_l)) = 1);
select test.eq('a scan again raises nothing new for it', (select count(*) from tasks where dedupe_key = 'bank_unmatched:' || (select unknown from x49_l)), 1::bigint);
select app.bank_unmatched_scan();
select test.eq('still one To do after another scan', (select count(*) from tasks where dedupe_key = 'bank_unmatched:' || (select unknown from x49_l)), 1::bigint);
select test.ok('the notice has its values', (select (x ->> 'bank_direction') = 'in' and (x ->> 'bank_amount') = app.fmt_money(4242) and x ? 'bank_hint' and x ? 'bank_posted_on'
  from (select app.notification_payload('staff_bank_line_unmatched', e, '{}'::jsonb) x from app_events e where e.code = 'staff_bank_line_unmatched' and e.entity_id = (select unknown from x49_l)) q));
select test.eq('the notice is in the catalogue for Finance and the Admins, in the morning digest',
  (select audience || ':' || array_to_string(also_sent_to, ',') || ':' || is_digest || ':' || digest_slot from notification_catalogue where code = 'staff_bank_line_unmatched'), 'staff_va_finance:staff_admin:true:morning');
insert into payout_reconciliations (id, processor, processor_payout_ref, paid_on, amount_cents) values (test.id('x49:po5'), 'stripe', 'po_x49_5', app.today() - 5, 4242);
select app.bank_line_match(test.id('x49_fin'), jsonb_build_object('line', (select unknown from x49_l), 'pick', 'payout_reconciliations:' || test.id('x49:po5')));
select test.eq('matching closes its To do', (select t.status from bank_lines l join tasks t on t.id = l.todo_task_id where l.id = (select unknown from x49_l)), 'done');
select test.eq('a recent line is not a To do yet (under 2 days)', (select todo_task_id is null from bank_lines where description = 'INTEREST'), true);

-- the typed balance
select test.throws('a balance in the future is refused', format($$select app.bank_balance_set(test.id('x49_fin'), jsonb_build_object('account_id', %L, 'balance_cents', 5, 'as_of', app.today() + 1))$$, (select id from bank_accounts where account_hash = repeat('a', 64))), 'future');
select app.bank_balance_set(test.id('x49_fin'), jsonb_build_object('account_id', (select id from bank_accounts where account_hash = repeat('a', 64)), 'balance_cents', 2500000, 'as_of', app.today()));

-- the dashboard: Admin and Finance only, with the figures moved by this suite
select test.throws('customer service does not see the dashboard', $$select app.finance_dashboard(test.id('x49_cs'), '{}')$$, 'Finance or an Admin');
select test.throws('nor the bank lines', $$select app.bank_lines_view(test.id('x49_cs'), '{}')$$, 'Finance or an Admin');
create temp table x49_d as select app.finance_dashboard(test.id('x49_fin'), '{}') d;
grant all on x49_d to public;
select test.eq('the bank balance is the latest one', (select (d -> 'bank' ->> 'total_cad_cents')::bigint - (b -> 'bank' ->> 'total_cad_cents')::bigint from x49_d, x49_base), 2500000::bigint);
select test.eq('HST paid on the expense counts for the quarter', (select (d -> 'hst' ->> 'paid_cents')::bigint - (b -> 'hst' ->> 'paid_cents')::bigint from x49_d, x49_base),
  case when date_trunc('quarter', app.today() - 2) = date_trunc('quarter', app.today()) then 1300::bigint else 0::bigint end);
select test.eq('the owner payout paid this month', (select (d -> 'money_out' -> 'owner_payouts' ->> 'paid_month_cents')::bigint - (b -> 'money_out' -> 'owner_payouts' ->> 'paid_month_cents')::bigint from x49_d, x49_base),
  case when date_trunc('month', app.today() - 3) = date_trunc('month', app.today()) then 64017::bigint else 0::bigint end);
select test.eq('twelve months of money in and out', (select jsonb_array_length(d -> 'pnl') from x49_d), 12);
select test.ok('the reconciliation counts the lines', (select (d -> 'reconciliation' ->> 'matched')::int >= 5 and (d -> 'reconciliation' ->> 'unmatched')::int >= 1 from x49_d));
select test.ok('every section is there', (select d ?& array['bank', 'money_in', 'deposits', 'insurers', 'renters_overdue', 'money_out', 'hst', 'pnl', 'reconciliation'] from x49_d));
select test.eq('the door serves it to Finance', (app.door(test.id('x49_fin'), 'aal2', 'va_read', 'finance_dashboard', '{"_va":"finance"}') ? 'hst'), true);
select test.eq('the door imports for an Admin (a repeat here)', (app.door(test.id('x49_admin'), 'aal2', 'admin_do', 'bank_import', jsonb_build_object('account', jsonb_build_object('last4', '4567', 'hash', repeat('a', 64), 'currency', 'CAD'),
  'source', 'csv', 'file_sha256', repeat('1', 64), 'lines', test.x49_lines())) ->> 'repeat'), 'true');
select test.throws('the door refuses customer service', $$select app.door(test.id('x49_cs'), 'aal2', 'va_read', 'bank_lines', '{}')$$, 'Finance or an Admin');

-- row-level security: read only, Admin and Finance
select test.login(test.id('x49_fin'));
select test.ok('Finance reads the bank lines', test.visible('select 1 from bank_lines') >= 7);
select test.throws('Finance cannot change a line directly', $$update bank_lines set note = 'x'$$);
select test.logout();
select test.login(test.id('x49_cs'));
select test.eq('customer service sees no bank line', test.visible('select 1 from bank_lines'), 0::bigint);
select test.eq('nor a bank account', test.visible('select 1 from bank_accounts'), 0::bigint);
select test.logout();
select test.eq('only the server runs the finance functions', (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'app' and p.proname in ('bank_import', 'bank_line_match', 'finance_dashboard', 'bank_lines_view', 'bank_unmatched_scan')
    and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))), 0::bigint);

-- ================================================================ REQ-976/977/978 (6460-6462, the co-owner doc 2 edits 19, 20, 25-28). Fixtures "x49m".
select test.mk_user('x49m_fld', 'field');
update staff_profiles set single_limit_cents = 5000000 where user_id = test.id('x49_fin');
select test.mk_user('x49m_fleet', 'va', 'fleet');
select test.mk_owner('x49m_o');
select test.mk_vehicle('X49MA', 'x49m_o');
select test.mk_renter('x49m_r');
select test.mk_booking('X49M-1', 'X49MA', 'x49m_r', '2026-12-20 10:00', '2026-12-23 10:00', 'confirmed', 30000);
select test.mk_booking('X49M-2', 'X49MA', 'x49m_r', '2027-01-05 10:00', '2027-01-08 10:00', 'confirmed', 30000);
select test.mk_booking('X49M-3', 'X49MA', 'x49m_r', '2027-02-05 10:00', '2027-02-08 10:00', 'expired', 30000);
-- nothing paid yet on these bookings
update booking_line_items set payment_id = null where booking_id in (test.id('booking:X49M-1'), test.id('booking:X49M-2'), test.id('booking:X49M-3'));
delete from payments where booking_id in (test.id('booking:X49M-1'), test.id('booking:X49M-2'), test.id('booking:X49M-3'));
create function test.x49m(p_by text, p_name text, p jsonb) returns jsonb language sql as $$
  select app.door(test.id(p_by), 'aal2', case when p_name in ('money_in_unmatched', 'company_claims', 'invoices', 'expense_month', 'money_sync') then 'admin_read' else 'admin_do' end, p_name, p) $$;
create temp table x49m_k (k text primary key, v jsonb);
grant all on x49m_k to public;

-- edit 19: one payment split over two bookings, with who received it
insert into x49m_k select 'split', test.x49m('x49_fin', 'money_in_record', jsonb_build_object('amount_cents', 30000, 'method', 'e_transfer', 'reference', 'X49MREF1',
  'received_by', test.id('x49m_fld'), 'payer_name', 'X49 Payer', 'received_on', app.today() - 1,
  'parts', jsonb_build_array(jsonb_build_object('booking', 'X49M-1', 'covers', 'both', 'amount_cents', 20000), jsonb_build_object('booking', 'X49M-2', 'covers', 'both', 'amount_cents', 10000))));
select test.eq('a payment split over two bookings: both recorded, fully matched', (select (v ->> 'status') || '/' || jsonb_array_length(v -> 'recorded') from x49m_k where k = 'split'), 'matched/2');
select test.eq('each booking has its part, the second numbered', (select string_agg(m.amount_cents || ':' || m.reference, ',' order by m.amount_cents desc) from manual_payments m
  where m.booking_id in (test.id('booking:X49M-1'), test.id('booking:X49M-2')) and m.voided_at is null), '20000:X49MREF1,10000:X49MREF1 (part 2)');
select test.ok('the note says who received it and from whom', (select bool_and(m.note like '%[from X49 Payer]%[received by %') from manual_payments m where m.booking_id = test.id('booking:X49M-1')));
-- warn, do not block: more than owed, the same reference again
insert into x49m_k select 'over', test.x49m('x49_fin', 'money_in_record', jsonb_build_object('amount_cents', 900000, 'method', 'cash',
  'parts', jsonb_build_array(jsonb_build_object('booking', 'X49M-1', 'covers', 'both', 'amount_cents', 900000))));
select test.eq('more than the booking owes: a warning, nothing recorded yet', (select (v ->> 'needs_confirm') || '/' || (v -> 'warnings' -> 0 ->> 'code') from x49m_k where k = 'over'), 'true/overpay');
select test.eq('the same reference again: a duplicate warning', (test.x49m('x49_fin', 'money_in_record', jsonb_build_object('amount_cents', 500, 'method', 'e_transfer', 'reference', 'x49mref1')) -> 'warnings' -> 0 ->> 'code'), 'duplicate');
select test.eq('Record anyway records the overpayment', (test.x49m('x49_fin', 'money_in_record', jsonb_build_object('amount_cents', 900000, 'method', 'cash', 'confirm', true,
  'parts', jsonb_build_array(jsonb_build_object('booking', 'X49M-1', 'covers', 'both', 'amount_cents', 900000)))) ->> 'status'), 'matched');
select test.throws('a card payment is not typed here', $$select test.x49m('x49_fin', 'money_in_record', '{"amount_cents": 100, "method": "card"}')$$, 'Record card payment');
select test.throws('the parts cannot add up to more than the payment', $$select test.x49m('x49_fin', 'money_in_record', jsonb_build_object('amount_cents', 100, 'method', 'cash',
  'parts', jsonb_build_array(jsonb_build_object('booking', 'X49M-2', 'amount_cents', 200))))$$, 'more than the payment');
select test.throws('an owner cannot record payments', $$select app.money_in_record(test.id('x49m_o'), '{"amount_cents": 100, "method": "cash"}')$$, 'records payments');
-- unmatched, then matched in one step; a closed booking waits with a To do
insert into x49m_k select 'un', test.x49m('x49_fin', 'money_in_record', jsonb_build_object('amount_cents', 7000, 'method', 'bank_transfer', 'reference', 'X49MWIRE', 'payer_name', 'Renter X49m'));
select test.eq('no booking given: it waits in Unmatched', (select v ->> 'status' from x49m_k where k = 'un'), 'unmatched');
select test.eq('customer service sees no bank or Airwallex details', jsonb_array_length(app.money_in_unmatched(test.id('x49_cs'), '{}') -> 'bank') + jsonb_array_length(app.money_in_unmatched(test.id('x49_cs'), '{}') -> 'airwallex'), 0);
select test.ok('the Unmatched list shows it', (select exists (select 1 from jsonb_array_elements(test.x49m('x49_fin', 'money_in_unmatched', '{}') -> 'manual') e where e ->> 'id' = (select v ->> 'id' from x49m_k where k = 'un'))));
insert into x49m_k select 'closed', test.x49m('x49_fin', 'money_in_match', jsonb_build_object('id', (select v ->> 'id' from x49m_k where k = 'un'), 'confirm', true,
  'parts', jsonb_build_array(jsonb_build_object('booking', 'X49M-3', 'amount_cents', 7000))));
select test.eq('a payment for an expired booking stays unmatched and raises a To do', (select v ->> 'status' from x49m_k where k = 'closed') || '/' ||
  (select count(*) from tasks t where t.task_type = 'payment_closed_booking' and t.booking_id = test.id('booking:X49M-3')), 'unmatched/1');
select test.eq('Match puts it on the right booking', (test.x49m('x49_fin', 'money_in_match', jsonb_build_object('id', (select v ->> 'id' from x49m_k where k = 'un'), 'confirm', true,
  'parts', jsonb_build_array(jsonb_build_object('booking', 'X49M-2', 'covers', 'later', 'amount_cents', 7000)))) ->> 'status'), 'matched');
insert into x49m_k select 'aside', test.x49m('x49_fin', 'money_in_record', jsonb_build_object('amount_cents', 1234, 'method', 'cash'));
select test.throws('setting aside needs what it is', $$select test.x49m('x49_fin', 'money_in_set_aside', jsonb_build_object('id', (select v ->> 'id' from x49m_k where k = 'aside')))$$, 'Say what it is');
select test.eq('set aside with a reason', (test.x49m('x49_fin', 'money_in_set_aside', jsonb_build_object('id', (select v ->> 'id' from x49m_k where k = 'aside'), 'reason', 'Transfer between our accounts')) ->> 'status'), 'set_aside');
select test.throws('only an Admin voids', $$select test.x49m('x49_fin', 'money_in_set_aside', jsonb_build_object('id', (select v ->> 'id' from x49m_k where k = 'aside'), 'void', true, 'reason', 'Typo'))$$, 'Only an Admin');
select test.ok('every step is in the audit log', (select count(*) >= 4 from audit_log where action in ('money_in_record', 'money_in_match', 'money_in_set_aside') and actor_user_id = test.id('x49_fin')));

-- edit 26: a company claim, its costs and recoveries; edit 25: an invoice to anyone linked to it
insert into x49m_k select 'claim', test.x49m('x49m_fleet', 'company_claim_save', jsonb_build_object('_va', 'fleet', 'booking', 'X49M-1', 'kind', 'damage', 'description', 'X49 rear bumper scrape'));
select test.eq('a claim takes the car and the renter from the booking', (select (v ->> 'vehicle_id') = test.id('vehicle:X49MA')::text and (v ->> 'renter_id') = test.id('renter:x49m_r')::text from x49m_k where k = 'claim'), true);
select test.throws('customer service cannot see claims', $$select app.company_claims_read(test.id('x49_cs'), '{}')$$, 'Admin, Finance or Fleet');
select test.lives('an estimate', $$select test.x49m('x49_fin', 'company_claim_item', jsonb_build_object('claim', (select v ->> 'claim_number' from x49m_k where k = 'claim'), 'kind', 'estimate', 'amount_cents', 80000))$$);
select test.lives('a repair invoice paid', $$select test.x49m('x49_fin', 'company_claim_item', jsonb_build_object('claim', (select v ->> 'claim_number' from x49m_k where k = 'claim'), 'kind', 'invoice', 'amount_cents', 75000, 'vendor', 'X49 Body'))$$);
select test.lives('money recovered from the insurer', $$select test.x49m('x49_fin', 'company_claim_item', jsonb_build_object('claim', (select v ->> 'claim_number' from x49m_k where k = 'claim'), 'kind', 'recovery', 'amount_cents', 50000, 'from_party', 'insurer'))$$);
select test.throws('a recovery says from whom', $$select test.x49m('x49_fin', 'company_claim_item', jsonb_build_object('claim', (select v ->> 'claim_number' from x49m_k where k = 'claim'), 'kind', 'recovery', 'amount_cents', 100))$$, 'Recovered from');
insert into x49m_k select 'inv', test.x49m('x49_fin', 'invoice_save', jsonb_build_object('to_name', 'X49 Renter', 'to_email', 'x49m@example.test', 'claim', (select v ->> 'claim_number' from x49m_k where k = 'claim'),
  'lines', jsonb_build_array(jsonb_build_object('description', 'Deductible', 'quantity', 1, 'unit_cents', 20000, 'hst', false), jsonb_build_object('description', 'Admin fee', 'quantity', 2, 'unit_cents', 1000, 'hst', true))));
select test.eq('an invoice to anyone: the lines and HST add up', (select (v ->> 'total_cents') || '/' || (v ->> 'general') from x49m_k where k = 'inv'), (20000 + 2000 + public.calc_hst(2000))::text || '/true');
select test.throws('customer service cannot write invoices', $$select app.invoice_save(test.id('x49_cs'), '{"to_name": "X", "lines": [{"description": "x", "unit_cents": 1}]}')$$, 'Finance or an Admin');
update x49m_k set v = test.x49m('x49_fin', 'invoice_send', jsonb_build_object('id', v ->> 'id')) where k = 'inv';
select test.eq('sending numbers it INV- and queues the email with the pay page', (select (v ->> 'invoice_number' like 'INV-%') || '/' ||
  (select count(*) from notification_outbox o where o.code = 'customer_invoice' and o.entity_id = (x.v ->> 'id')::uuid and o.payload ->> 'pay_url' like '%/pay/invoice/%') from x49m_k x where k = 'inv'), 'true/1');
select test.eq('the pay page finds it by its link', (select public.server_invoice_by_token((v ->> 'view_token')::uuid) ->> 'invoice_number' = v ->> 'invoice_number' from x49m_k where k = 'inv'), true);
select test.eq('a card payment in US dollars is refused', (select public.server_invoice_card_paid(jsonb_build_object('id', v ->> 'id', 'intent_id', 'int_x49m_usd', 'status', 'succeeded', 'currency', 'usd', 'amount_cents', 100)) ->> 'reason' from x49m_k where k = 'inv'), 'currency');
insert into x49m_k select 'card1', public.server_invoice_card_paid(jsonb_build_object('id', v ->> 'id', 'intent_id', 'int_x49m_1', 'status', 'succeeded', 'currency', 'cad', 'amount_cents', 22260)) from x49m_k where k = 'inv';
insert into x49m_k select 'card2', public.server_invoice_card_paid(jsonb_build_object('id', v ->> 'id', 'intent_id', 'int_x49m_1', 'status', 'succeeded', 'currency', 'cad', 'amount_cents', 22260)) from x49m_k where k = 'inv';
select test.eq('the card payment records itself once', (select v ->> 'ok' from x49m_k where k = 'card1') || '/' || (select v ->> 'already' from x49m_k where k = 'card2')
  || '/' || (select count(*) from partner_invoice_payments p where p.processor_payment_id = 'int_x49m_1'), 'true/true/1');
select test.throws('a card-paid invoice is not voided before the Admin refund', $$select app.partner_invoice_void(test.id('x49_fin'), jsonb_build_object('id', (select v ->> 'id' from x49m_k where k = 'inv'), 'reason', 'x'))$$, 'refunds the card payment first');
select test.throws('nor its card payment', $$select app.partner_invoice_pay(test.id('x49_fin'), jsonb_build_object('id', (select v ->> 'id' from x49m_k where k = 'inv'),
  'void_payment', (select p.id from partner_invoice_payments p where p.processor_payment_id = 'int_x49m_1')))$$, 'not voided here');
select test.eq('the claim adds up: paid 750, recovered 500 + the paid invoice', (select (j ->> 'paid_cents') || '/' || (j ->> 'recovered_cents') || '/' || (j -> 'by_party' ->> 'insurer')
  from (select test.x49m('x49_fin', 'company_claims', jsonb_build_object('id', v ->> 'claim_number')) j from x49m_k where k = 'claim') q), '75000/72260/50000');
-- REQ-1528: the held deposit comes off an invoice. A draft only plans it and tells nobody; sending takes it off once; a void puts it back
select test.mk_booking('X49M-D', 'X49MA', 'x49m_r', '2026-12-01 10:00', '2026-12-04 10:00', 'on_rent', 30000);
delete from deposits where booking_id = test.id('booking:X49M-D');
insert into deposits (booking_id, amount_cents, method, paid_method, status, captured_cents, taken_at) values (test.id('booking:X49M-D'), 100000, 'offline', 'e_transfer', 'captured', 100000, now());
create function test.x49m_dep() returns text language sql as $$ select applied_cents || '/' || held_back_cents || '/' || status from deposits where booking_id = test.id('booking:X49M-D') $$;
create function test.x49m_inv(p jsonb) returns jsonb language sql as $$ select test.x49m('x49_fin', 'invoice_save', jsonb_build_object('to_name', 'X49 Renter', 'to_email', 'x49m@example.test', 'booking', 'X49M-D',
  'lines', jsonb_build_array(jsonb_build_object('description', 'Towing', 'quantity', 1, 'unit_cents', 300000, 'hst', true))) || p) $$;
select test.eq('REQ-1528: the editor sees what it can take off', (select (j ->> 'available_cents') || '/' || (j ->> 'over') from (select test.x49m('x49_fin', 'invoices', '{"deposit_for": "X49M-D"}') j) q), '100000/false');
select test.throws('REQ-1528: never more than is held', $$select test.x49m_inv('{"deposit_cents": 100001}')$$, 'Only $1,000.00 of the deposit is left');
select test.throws('REQ-1528: nor more than the invoice', $$select test.x49m_inv('{"deposit_cents": 100000, "lines": [{"description": "x", "unit_cents": 5000, "hst": false}]}')$$, 'more than the invoice');
insert into x49m_k select 'dinv', test.x49m_inv('{"deposit_cents": 100000}');
select test.eq('REQ-1528: a draft shows what is left to pay, moves nothing and emails nobody', (select (v ->> 'total_cents') || '/' || (v ->> 'balance_cents') || '/' || test.x49m_dep() || '/' ||
  (select count(*) from notification_outbox o where o.entity_id = (x.v ->> 'id')::uuid) || '/' || jsonb_array_length(public.server_renter_after_trip(test.id('booking:X49M-D'), test.id('x49m_r')) -> 'charges') from x49m_k x where k = 'dinv'), '339000/239000/0/0/captured/0/0');
select test.eq('REQ-1528: the link of a draft opens nothing', (select public.server_invoice_by_token((v ->> 'view_token')::uuid) from x49m_k where k = 'dinv'), null::jsonb);
select test.ok('REQ-1528: that money is not given back while the draft takes it', (select app.deposit_blockers(test.id('booking:X49M-D')) @> '[{"kind": "invoice"}]'));
select app.invoice_reminders(now() + interval '60 days');
select test.eq('REQ-1528: no job sends a draft', (select (select count(*) from notification_outbox o where o.entity_id = (x.v ->> 'id')::uuid) || '/' || (select i.status from partner_invoices i where i.id = (x.v ->> 'id')::uuid) from x49m_k x where k = 'dinv'), '0/draft');
select test.throws('REQ-1528: two drafts never take the same money', $$select test.x49m_inv('{"deposit_cents": 1}')$$, 'Another draft invoice');
select test.eq('REQ-1528: a save that does not name the deposit keeps it', (select test.x49m_inv(jsonb_build_object('id', v ->> 'id')) ->> 'deposit_cents' from x49m_k where k = 'dinv'), '100000');
select test.throws('REQ-1528: not while the car is out', $$select test.x49m('x49_fin', 'invoice_send', jsonb_build_object('id', (select v ->> 'id' from x49m_k where k = 'dinv')))$$, 'not back yet');
set session_replication_role = replica;   -- the return itself is tested elsewhere
update bookings set status = 'returned', checked_in_at = '2026-12-04 10:00-05' where id = test.id('booking:X49M-D');
set session_replication_role = origin;
-- 7980: that money is not given back another way: not by a refund of its own payment, not by an Admin past the blockers
insert into payments (id, booking_id, renter_id, purpose, kind, method, amount_cents, status, processed_at)
select test.id('x49m_dpay'), b.id, b.renter_id, 'deposit', 'charge', 'e_transfer', 100000, 'succeeded', now() from bookings b where b.id = test.id('booking:X49M-D');
create function test.x49m_refund(p_cents bigint) returns text language sql as $$ insert into refunds (booking_id, payment_id, reason, amount_cents, status, requested_by, approved_by)
  values (test.id('booking:X49M-D'), test.id('x49m_dpay'), 'other', p_cents, 'approved', test.id('x49_admin'), test.id('x49_admin')) returning status $$;
create function test.x49m_money() returns text language sql as $$ select (m #>> '{deposit_state,over_cents}') || '/' || (m ->> 'deposit_on_draft_cents') || '/' || (m ->> 'deposit_on_invoice_cents')
  from app.booking_money(test.id('x49_admin'), '{"booking": "X49M-D"}') m $$;
create function test.x49m_try(p_sql text) returns text language plpgsql as $$ declare v text; begin execute p_sql into v; return v; exception when others then return sqlerrm; end $$;
-- the tolls and tickets are checked: only the invoice is left to say no. Undone after, so the answers are kept and read below it
begin;
create or replace function app.deposit_blockers(p_booking uuid) returns jsonb language sql stable as $$ select '[{"kind": "invoice", "label": "A draft invoice"}]'::jsonb $$;
insert into booking_statements (booking_id, statement_number, kind) values (test.id('booking:X49M-D'), 'X49M-ST', 'check_in');
select test.x49m_try('select test.x49m_refund(50000)') as x49_t1,
  test.x49m_try($$select app.settle_deposit(test.id('booking:X49M-D'), test.id('x49_admin'), '{"override_reason": "the Money tab says to return it"}')$$) as x49_t2 \gset
update partner_invoices set deposit_cents = 70000 where id = (select (v ->> 'id')::uuid from x49m_k where k = 'dinv');
select test.x49m_try('select test.x49m_refund(30000)') as x49_t3 \gset
select test.x49m_try($$select app.settle_deposit(test.id('booking:X49M-D'), test.id('x49_admin'), '{"hold_back_cents": 70000, "hold_back_reason": "on the invoice", "hold_back_until": "2026-12-10", "override_reason": "the Money tab says to return it"}') ->> 'released_cents'$$) as x49_t4,
  app.invoice_deposit_state(test.id('booking:X49M-D')) ->> 'held_cents' as x49_t5 \gset
rollback;
select test.ok('REQ-1528: a refund of the deposit does not take what a draft uses', :'x49_t1' like '%$0.00 of it can go back%');
select test.ok('REQ-1528: nor does an Admin release it with a reason', :'x49_t2' like 'Only $0.00 of this deposit is free%');
select test.eq('REQ-1528: what the draft leaves can go back, once, and an invoice then counts it as gone', :'x49_t3' || '/' || :'x49_t4' || '/' || :'x49_t5', 'approved/0/70000');
select test.eq('REQ-1528: the Money tab says it is on a draft, with nothing over to return', test.x49m_money(), '0/100000/0');
update deposits set held_back_cents = 40000, held_back_reason = 'X49 tolls' where booking_id = test.id('booking:X49M-D');
update x49m_k set v = test.x49m('x49_fin', 'invoice_send', jsonb_build_object('id', v ->> 'id')) where k = 'dinv';
select test.eq('REQ-1528: sent, the deposit is off once, the email and the pay page ask for the rest', (select (v ->> 'balance_cents') || '/' || test.x49m_dep() || '/' ||
  (select (o.payload ->> 'invoice_balance') || '/' || (o.payload ->> 'deposit_amount') from notification_outbox o where o.code = 'customer_invoice' and o.entity_id = (x.v ->> 'id')::uuid) || '/' ||
  (public.server_invoice_by_token((v ->> 'view_token')::uuid) ->> 'balance_cents') || '/' || (select count(*) from deposit_events e join deposits d on d.id = e.deposit_id where d.booking_id = test.id('booking:X49M-D') and e.kind = 'applied')
  from x49m_k x where k = 'dinv'), '239000/100000/0/settled/$2,390.00/$1,000.00/239000/1');
set session_replication_role = replica;
insert into manual_payments (id, payment_id, target, booking_id, covers, amount_cents, method, received_on, recorded_by)
values (test.id('x49m_dm'), test.id('x49m_dmp'), 'booking', test.id('booking:X49M-D'), 'deposit', 100000, 'e_transfer', '2026-12-01', test.id('x49_fin'));
set session_replication_role = origin;
select test.throws('REQ-1528: a deposit an invoice took is not voided under it', $$select app.void_manual_payment(test.id('x49_admin'), test.id('x49m_dm'), 'typed by mistake')$$, 'on the invoice first');
select test.lives('REQ-1528: sent again', $$select test.x49m('x49_fin', 'invoice_send', jsonb_build_object('id', (select v ->> 'id' from x49m_k where k = 'dinv'), 'email', false))$$);
select test.eq('REQ-1528: sending again takes nothing more, and the renter sees what the deposit paid', test.x49m_dep() || '/' ||
  (public.server_renter_after_trip(test.id('booking:X49M-D'), test.id('x49m_r')) #>> '{charges,0,from_deposit_cents}'), '100000/0/settled/100000');
select test.eq('REQ-1528: nothing of it is left to give back or to take off again', app.deposit_held_cents(test.id('booking:X49M-D')) || '/' || (app.invoice_deposit_state(test.id('booking:X49M-D')) ->> 'available_cents'), '0/0');
select test.throws('REQ-1528: a refund of the deposit is refused once the invoice took it', $$select test.x49m_refund(50000)$$, '$0.00 of it can go back');
select test.eq('REQ-1528: the Money tab says the invoice took it', test.x49m_money(), '0/0/100000');
select test.eq('REQ-1528: a card pays only what is left', (select public.server_invoice_card_paid(jsonb_build_object('id', v ->> 'id', 'intent_id', 'int_x49m_d', 'status', 'succeeded', 'currency', 'cad', 'amount_cents', 339000)) ->> 'reason' from x49m_k where k = 'dinv'), 'amount_mismatch');
create function test.x49m_undep() returns jsonb language sql as $$ select test.x49m('x49_fin', 'partner_invoice_pay', jsonb_build_object('id', v ->> 'id', 'void_payment', (select p.id from partner_invoice_payments p where p.invoice_id = (v ->> 'id')::uuid and p.method = 'deposit'))) from x49m_k where k = 'dinv' $$;
select test.eq('REQ-1528: voiding that line asks for it all again and puts the money back, once', (test.x49m_undep() ->> 'balance_cents') || '/' || (test.x49m_undep() ->> 'balance_cents') || '/' || test.x49m_dep(), '339000/339000/0/0/captured');
update deposits set method = 'card_hold', paid_method = null, status = 'held', captured_cents = 0 where booking_id = test.id('booking:X49M-D');
select test.throws('REQ-1528: a card hold is not money yet', $$select test.x49m_inv('{"deposit_cents": 100}')$$, 'hold on the card');
update deposits set status = 'captured', captured_cents = 30000 where booking_id = test.id('booking:X49M-D');
insert into x49m_k select 'dq', app.invoice_quick(test.id('x49_fin'), '{"booking": "X49M-D", "description": "Towing", "amount_cents": 50000, "deposit_cents": 30000, "draft": true}');
select test.eq('REQ-1528: an agent saves a draft the same way, then sends it on its own', (select (v ->> 'draft') || '/' || (v ->> 'balance_cents') || '/' || test.x49m_dep() from x49m_k where k = 'dq') || '/' ||
  (select (r ->> 'balance_cents') || '/' || (r ->> 'deposit_cents') from (select app.invoice_quick(test.id('x49_fin'), jsonb_build_object('booking', 'X49M-D', 'send_draft', v ->> 'id', 'email', false)) r from x49m_k where k = 'dq') q) , 'true/26500/0/0/captured/26500/30000');
select test.eq('partner invoice lists and the kickback report leave general invoices out', (select count(*) from app.kickback_rows(app.today() - 30, app.today() + 1) k where k.invoice_number like 'INV-%'), 0::bigint);

-- REQ-1547 (7983): a refund of the deposit's own payment is written on the deposit, so no later release pays it again, and the other way round
select test.mk_booking('X49M-R', 'X49MA', 'x49m_r', '2026-11-01 10:00', '2026-11-04 10:00', 'on_rent', 30000);
delete from deposits where booking_id = test.id('booking:X49M-R');
insert into payments (id, booking_id, renter_id, purpose, kind, method, amount_cents, status, processed_at)
select test.id(x.k), b.id, b.renter_id, 'deposit', x.kind, 'card', 100000, x.st, now() from bookings b, (values ('x49r_pay', 'charge', 'succeeded'), ('x49r_hold', 'hold', 'authorized')) x(k, kind, st) where b.id = test.id('booking:X49M-R');
insert into deposits (booking_id, amount_cents, method, status, captured_cents, taken_at, hold_payment_id) values (test.id('booking:X49M-R'), 100000, 'charged', 'captured', 100000, now(), test.id('x49r_pay'));
insert into payment_processor_details (payment_id, processor, processor_payment_id) values (test.id('x49r_pay'), 'airwallex', 'int_x49r');
insert into booking_statements (booking_id, statement_number, kind) values (test.id('booking:X49M-R'), 'X49R-ST', 'check_in');
set session_replication_role = replica;
update bookings set status = 'returned', checked_in_at = '2026-11-04 10:00-05' where id = test.id('booking:X49M-R');
set session_replication_role = origin;
create function test.x49r_refund(p_cents bigint, p_pay text default 'x49r_pay') returns text language sql as $$ insert into refunds (booking_id, payment_id, reason, amount_cents, status, requested_by, approved_by)
  values (test.id('booking:X49M-R'), test.id(p_pay), 'other', p_cents, 'approved', test.id('x49_admin'), test.id('x49_admin')) returning status $$;
create function test.x49r_dep() returns text language sql as $$ select d.released_cents || '/' || app.deposit_held_cents(d.booking_id) || '/' || d.status || '/' || b.status from deposits d join bookings b on b.id = d.booking_id where b.id = test.id('booking:X49M-R') $$;
create function test.x49r_set(p text) returns text language sql as $$ update refunds set status = p where booking_id = test.id('booking:X49M-R') returning test.x49r_dep() $$;
create function test.x49r_settle() returns text language sql as $$ select app.settle_deposit(test.id('booking:X49M-R'), test.id('x49_admin'), '{"override_reason": "the tolls were checked by hand"}') ->> 'released_cents' $$;
begin;
create or replace function app.deposit_blockers(p_booking uuid) returns jsonb language sql stable as $$ select '[]'::jsonb $$;
savepoint s;
select test.x49m_try('select test.x49r_refund(40000)') as x49_r1, test.x49r_dep() as x49_r2, test.x49m_try('select test.x49r_settle()') as x49_r3 \gset
select test.x49r_dep() as x49_r4, test.x49m_try('select test.x49r_refund(1)') as x49_r5 \gset
rollback to s;
select test.x49m_try('select test.x49r_refund(100000)') as x49_r6 \gset
select test.x49r_dep() as x49_r7 \gset
select test.x49r_set('failed') \gset x49_
select test.x49r_dep() as x49_r8, test.x49m_try('select test.x49r_settle()') as x49_r9, test.x49m_try($$select test.x49r_set('processing')$$) as x49_r10 \gset
rollback to s;
insert into payments (id, booking_id, renter_id, purpose, kind, method, amount_cents, status, processed_at)
select test.id('x49r_twice'), b.id, b.renter_id, 'deposit', 'charge', 'card', 100000, 'succeeded', now() from bookings b where b.id = test.id('booking:X49M-R');
select test.x49m_try($$select test.x49r_refund(100000, 'x49r_twice')$$) as x49_r11 \gset
select test.x49r_dep() as x49_r12, test.x49m_try('select test.x49r_refund(100000)') as x49_r13 \gset
select test.x49r_dep() as x49_r14, test.x49m_try($$select test.x49r_refund(100, 'x49r_twice')$$) as x49_r15 \gset
rollback to s;
select test.x49m_try($$select test.x49r_refund(100000, 'x49r_hold')$$) as x49_r16 \gset
select public.server_airwallex_refund_event('{"refund_id": "rfd_x49r", "status": "succeeded", "intent_id": "int_x49r", "amount_cents": 25000}') ->> 'recorded' as x49_r17 \gset
select test.x49r_dep() as x49_r18, test.x49m_try('select test.x49r_settle()') as x49_r19 \gset
rollback to s;
select public.server_airwallex_refund_event(format('{"refund_id": "rfd_x49r", "status": "%s", "intent_id": "int_x49r", "amount_cents": 25000}', x)::jsonb) ->> 'refund' as x49_r20 from unnest(array['succeeded', 'failed']) x offset 1 \gset
select test.x49r_dep() as x49_r21 \gset
select public.server_airwallex_refund_event('{"refund_id": "rfd_x49r", "status": "succeeded", "intent_id": "int_x49r", "amount_cents": 25000}') is not null as x49_x \gset
select test.x49r_dep() as x49_r27 \gset
rollback to s;
-- carried to another rental, a part held back there: the dashboard refund takes what is free there, and its failure puts that back there
select test.mk_booking('X49M-S', 'X49MA', 'x49m_r', '2026-11-05 10:00', '2026-11-08 10:00', 'on_rent', 30000) is null as x49_x \gset
delete from deposits where booking_id = test.id('booking:X49M-S');
insert into deposits (booking_id, amount_cents, method, status, captured_cents, taken_at, carried_from_deposit_id, held_back_cents, held_back_reason)
select test.id('booking:X49M-S'), 100000, 'carried_over', 'captured', 100000, now(), d.id, 70000, 'X49' from deposits d where d.booking_id = test.id('booking:X49M-R');
update deposits set status = 'carried_forward' where booking_id = test.id('booking:X49M-R');
create function test.x49r_two() returns text language sql as $$ select string_agg(d.status || ':' || d.released_cents || ':' || app.deposit_held_cents(d.booking_id), ' ' order by d.carried_from_deposit_id nulls first)
  from deposits d where d.booking_id in (test.id('booking:X49M-R'), test.id('booking:X49M-S')) $$;
select public.server_airwallex_refund_event('{"refund_id": "rfd_x49s", "status": "succeeded", "intent_id": "int_x49r", "amount_cents": 100000}') is not null as x49_x \gset
select test.x49r_two() as x49_r28 \gset
select public.server_airwallex_refund_event('{"refund_id": "rfd_x49s", "status": "failed", "intent_id": "int_x49r", "amount_cents": 100000}') is not null as x49_x \gset
select test.x49r_two() as x49_r29 \gset
rollback to s;
update deposits set method = 'offline', paid_method = 'e_transfer' where booking_id = test.id('booking:X49M-R');
update bookings set deposit_cents = 25000 where id = test.id('booking:X49M-R');
select app.deposit_state(test.id('booking:X49M-R')) ->> 'over_cents' as x49_r30, test.x49r_refund((app.deposit_state(test.id('booking:X49M-R')) ->> 'over_cents')::bigint) as x49_x \gset
select app.deposit_state(test.id('booking:X49M-R')) ->> 'over_cents' as x49_r31 \gset
rollback to s;
select test.x49r_refund(40000) as x49_x \gset
select (app.payment_void_website(test.id('x49_admin'), b, test.id('x49r_pay'), 'Reversed at the processor in November') ->> 'ok') as x49_r32 from bookings b where b.id = test.id('booking:X49M-R') \gset
select test.x49r_dep() as x49_r33 \gset
rollback to s;
insert into payments (id, booking_id, renter_id, purpose, kind, method, amount_cents, status, processed_at, parent_payment_id)
select test.id('x49r_twice'), b.id, b.renter_id, 'deposit', 'charge', 'card', 100000, 'succeeded', now(), null from bookings b where b.id = test.id('booking:X49M-R');
select test.x49r_refund(100000, 'x49r_twice') as x49_x \gset
insert into payments (id, booking_id, renter_id, purpose, kind, method, amount_cents, status, processed_at, parent_payment_id)
select test.id('x49r_back'), b.id, b.renter_id, 'deposit', 'refund', 'card', 100000, 'succeeded', now(), test.id('x49r_twice') from bookings b where b.id = test.id('booking:X49M-R');
update refunds set status = 'paid', refund_payment_id = test.id('x49r_back') where booking_id = test.id('booking:X49M-R');
update payments set status = 'failed' where id = test.id('x49r_back');
select test.x49r_set('failed') as x49_r35 \gset
update payments set status = 'succeeded' where id = test.id('x49r_back');
select test.x49r_set('paid') as x49_x \gset
select test.x49r_dep() as x49_r36 \gset
update payments set status = 'failed' where id = test.id('x49r_back');
select test.x49r_set('failed') as x49_x, test.x49r_set('processing') as x49_x \gset
select test.x49m_try('select test.x49r_refund(100000)') as x49_x \gset
select test.x49r_dep() as x49_r37 \gset
rollback to s;
update deposits set method = 'offline', paid_method = 'e_transfer' where booking_id = test.id('booking:X49M-R');
insert into manual_payments (id, payment_id, target, booking_id, method, amount_cents, received_on, recorded_by, covers)
values (test.id('x49r_manual'), test.id('x49r_pay'), 'booking', test.id('booking:X49M-R'), 'e_transfer', 100000, '2026-11-01', test.id('x49_admin'), 'deposit');
select test.x49r_refund(40000) as x49_x, test.x49m_try($$select app.void_manual_payment(test.id('x49_admin'), test.id('x49r_manual'), 'Recorded twice by mistake')$$) as x49_r34 \gset
rollback to s;
select app.booking_paid_cents(test.id('booking:X49M-R')) as x49_r22, (select sum(x.refunded_cents) from app.booking_split_parts(test.id('booking:X49M-R')) x) as x49_r23 \gset
select test.x49r_refund(40000) as x49_r24 \gset
update refunds set status = 'paid' where booking_id = test.id('booking:X49M-R');
select app.booking_paid_cents(test.id('booking:X49M-R')) as x49_r25, (select sum(x.refunded_cents) from app.booking_split_parts(test.id('booking:X49M-R')) x) as x49_r26 \gset
rollback;
-- 7989: a refund approved before 7983 is written on the deposit once; a second run changes nothing, and nothing is paid or released
begin;
set local session_replication_role = replica;
select test.x49r_refund(40000) as x49_x \gset
set local session_replication_role = origin;
select count(*) as x49_r38 from payments \gset
\ir ../migrations/7989_req1547_refunds_already_decided.sql
select test.x49r_dep() as x49_r39 \gset
\ir ../migrations/7989_req1547_refunds_already_decided.sql
select test.x49r_dep() || '/' || (count(*) - :x49_r38) as x49_r40 from payments \gset
rollback;
select test.eq('REQ-1547: an older refund is written down once', :'x49_r39' || ' ' || :'x49_r40', '40000/60000/captured/returned 40000/60000/captured/returned/0');
select test.eq('REQ-1547: one that failed and then went out counts again', :'x49_r27', '25000/75000/captured/returned');
select test.eq('REQ-1547: carried to another rental, it is taken there and put back there, never on the old one', :'x49_r28' || ' then ' || :'x49_r29', 'carried_forward:0:0 captured:30000:70000 then carried_forward:0:0 captured:0:100000');
select test.eq('REQ-1547: what is over goes back once', (:'x49_r30'::bigint > 0) || '/' || :'x49_r31', 'true/0');
select test.eq('REQ-1547: a payment voided with its refund leaves nothing given back', :'x49_r32' || ' ' || :'x49_r33', 'true 0/0/pending/returned');
select test.eq('REQ-1547: the second payment refunded, failed, then out after all: the deposit stays held', :'x49_r36', '0/100000/captured/returned');
select test.eq('REQ-1547: and issued again, the deposit''s own refund still comes off the deposit', :'x49_r37', '100000/0/settled/closed');
select test.ok('REQ-1547: nor is one recorded by hand voided once a part went back', :'x49_r34' like 'A part of this deposit was given back already%');
select test.eq('REQ-1547: a deposit refund is not rent given back: the rent paid and the owner''s part stay', :'x49_r25' || '/' || :'x49_r26', :'x49_r22' || '/' || :'x49_r23');
select test.eq('REQ-1547: a refund lowers what is held, and a later release pays only the rest', :'x49_r1' || ' ' || :'x49_r2' || ' ' || :'x49_r3' || ' ' || :'x49_r4', 'approved 40000/60000/captured/returned 60000 100000/0/settled/closed');
select test.ok('REQ-1547: a deposit given back is not refunded again', :'x49_r5' like 'Only $0.00 of the deposit%');
select test.eq('REQ-1547: refunded in full it is settled and the booking closes', :'x49_r6' || ' ' || :'x49_r7', 'approved 100000/0/settled/closed');
select test.eq('REQ-1547: a failed refund is held again, and can be released', :'x49_r8' || ' ' || :'x49_r9', '0/100000/captured/closed 100000');
select test.ok('REQ-1547: then the failed refund is not issued again', :'x49_r10' like 'Only $0.00 of the deposit%');
select test.eq('REQ-1547: paid twice, the second payment goes back and the deposit stays; then the deposit, never a third', :'x49_r11' || ' ' || :'x49_r12' || ' ' || :'x49_r13' || ' ' || :'x49_r14' || ' ' || (:'x49_r15' like 'Only $0.00%'),
  'approved 0/100000/captured/returned approved 100000/0/settled/closed true');
select test.ok('REQ-1547: a hold on the card is not refunded', :'x49_r16' like '%release it on the booking%');
select test.eq('REQ-1547: a refund made in the processor''s dashboard counts too, and comes back if it fails', :'x49_r17' || ' ' || :'x49_r18' || ' ' || :'x49_r19' || ' ' || :'x49_r21', 'true 25000/75000/captured/returned 75000 0/100000/captured/returned');

-- edit 20: a receipt paid with someone's own money is owed back; corrected later; the month adds up
create function test.x49m_receipt(p_by text, p jsonb) returns jsonb language sql as $$
  select app.door(test.id(p_by), 'aal2', 'ops_do', 'expense_log', jsonb_build_object('client_entry_id', gen_random_uuid(), 'category', 'field_towing', 'vendor', 'X49 Tow',
    'amount_cents', 10000, 'hst_cents', 1300, 'expense_on', app.today(), 'photos', jsonb_build_array(jsonb_build_object('path', 'expenses/' || extract(year from app.today())::int || '/' || test.id(p_by) || '/' || gen_random_uuid() || '.jpg', 'mime', 'image/jpeg'))) || p) $$;
insert into x49m_k select 'r1', test.x49m_receipt('x49m_fleet', jsonb_build_object('_va', 'fleet', 'paid_how', 'own', 'company_claim_id', (select v ->> 'id' from x49m_k where k = 'claim')));
select test.eq('own money: a reimbursement waits for Finance (pending), on the claim as a receipt', (select (v ->> 'reimbursement_status') || '/' ||
  (select count(*) from company_claim_items i where i.expense_entry_id = (x.v ->> 'id')::uuid and i.kind = 'receipt' and i.amount_cents = 11300) from x49m_k x where k = 'r1'), 'pending/1');
insert into x49m_k select 'r2', test.x49m_receipt('x49_fin', jsonb_build_object('paid_how', 'own', 'spent_by', test.id('x49m_fleet'), 'booking_number', 'X49M-1'));
select test.eq('Finance logs it for someone: owed to that person', (select r.status || '/' || (r.staff_id = test.id('x49m_fleet')) from staff_reimbursements r join expense_entries e on e.reimbursement_id = r.id where e.id = (select (v ->> 'id')::uuid from x49m_k where k = 'r2')), 'owed/true');
select test.throws('Fleet cannot log a receipt for someone else', $$select test.x49m_receipt('x49m_fleet', jsonb_build_object('_va', 'fleet', 'spent_by', test.id('x49_fin')))$$, 'for someone else');
select test.eq('the company card: nothing to pay back', (select (v ->> 'reimburse') from (select test.x49m_receipt('x49_fin', '{"paid_how": "company_card"}') v) q), 'false');
select test.lives('the amount read wrong is corrected', $$select test.x49m('x49_fin', 'expense_fix', jsonb_build_object('id', (select v ->> 'id' from x49m_k where k = 'r1'), 'amount_cents', 12000, 'hst_cents', 1560, 'category', 'field_parts'))$$);
select test.eq('the correction moves the reimbursement and the claim line, the first read is kept', (select r.amount_cents || '/' || (e.original ->> 'amount_cents') || '/' ||
  (select string_agg(i.amount_cents::text, ',' order by i.created_at) from company_claim_items i where i.expense_entry_id = e.id and i.voided_at is null)
  from expense_entries e join staff_reimbursements r on r.id = e.reimbursement_id where e.id = (select (v ->> 'id')::uuid from x49m_k where k = 'r1')), '13560/10000/13560');
select test.throws('customer service cannot correct a receipt', $$select app.expense_fix(test.id('x49_cs'), jsonb_build_object('id', (select v ->> 'id' from x49m_k where k = 'r2'), 'amount_cents', 1))$$, 'Admin, Finance or Fleet');
select test.eq('the month by person, category and car', (select (j -> 'by_person' -> 0 ->> 'name' is not null) || '/' ||
  ((select sum((c ->> 'total_cents')::bigint) from jsonb_array_elements(j -> 'by_category') c) = (j ->> 'total_cents')::bigint) || '/' ||
  exists (select 1 from jsonb_array_elements(j -> 'owing') o where o ->> 'staff_id' = test.id('x49m_fleet')::text and (o ->> 'owed_cents')::bigint >= 11300)
  from (select test.x49m('x49_fin', 'expense_month', jsonb_build_object('month', to_char(app.today(), 'YYYY-MM'))) j) q), 'true/true/true');
select test.throws('Fleet does not see the month', $$select test.x49m('x49m_fleet', 'expense_month', '{"_va": "fleet"}')$$, 'Finance or an Admin');

-- REQ-212 (7542): the part finder of a claim
create function test.x49p(p_by text, p jsonb) returns jsonb language sql as $$ select app.door(test.id(p_by), 'aal2', 'ops_do', 'claim_part', p) $$;
create function test.x49pr(p_by text, p jsonb) returns jsonb language sql as $$ select app.door(test.id(p_by), 'aal2', 'ops_read', 'claim_parts', p) $$;
select test.throws('customer service cannot open the part finder', $$select test.x49pr('x49_cs', '{"_va": "cs"}')$$, 'Admin, Finance or Fleet');
select test.throws('customer service cannot add a part', $$select test.x49p('x49_cs', '{"_va": "cs", "op": "add", "claim": "CLM-1", "names": "Bumper"}')$$, 'Admin, Finance or Fleet');
select test.eq('Fleet lists parts, one a line, blank lines and repeats dropped', test.x49p('x49m_fleet', jsonb_build_object('_va', 'fleet', 'op', 'add', 'claim', (select v ->> 'claim_number' from x49m_k where k = 'claim'),
  'names', E'X49 bumper\n\nx49 Bumper\r\nX49 clip')) ->> 'added', '2');
create function test.x49part(p_name text) returns text language sql as $$ select id::text from claim_parts where name ilike p_name $$;
select test.lives('six clips', $$select test.x49p('x49m_fleet', jsonb_build_object('_va', 'fleet', 'op', 'edit', 'part', test.x49part('X49 clip'), 'name', 'X49 clip', 'quantity', 6))$$);
select test.lives('a quote', $$select test.x49p('x49m_fleet', jsonb_build_object('_va', 'fleet', 'op', 'quote', 'part', test.x49part('X49 clip'), 'supplier', 'X49 dear', 'condition', 'used', 'price_cents', 500))$$);
select test.lives('a second quote, cheaper with its shipping', $$select test.x49p('x49m_fleet', jsonb_build_object('_va', 'fleet', 'op', 'quote', 'part', test.x49part('X49 clip'), 'supplier', 'X49 cheap', 'condition', 'used', 'price_cents', 200, 'shipping_cents', 1000))$$);
select test.throws('a link that is not a web address is refused', $$select test.x49p('x49m_fleet', jsonb_build_object('_va', 'fleet', 'op', 'quote', 'part', test.x49part('X49 clip'), 'supplier', 'X49 bad', 'condition', 'used', 'price_cents', 200, 'url', 'javascript:alert(1)'))$$, 'https://');
select test.eq('the cheapest total comes first: 6 at $2.00 plus $10.00, then 6 at $5.00', (select string_agg((q ->> 'supplier') || ':' || (q ->> 'total_cents'), ',' order by o)
  from jsonb_array_elements(test.x49pr('x49m_fleet', jsonb_build_object('_va', 'fleet', 'claim', (select v ->> 'claim_number' from x49m_k where k = 'claim'))) -> 'parts') x,
       jsonb_array_elements(x -> 'quotes') with ordinality z(q, o) where x ->> 'name' = 'X49 clip'), 'X49 cheap:2200,X49 dear:3000');
select test.throws('nothing is ordered before a quote is chosen', $$select test.x49p('x49_admin', jsonb_build_object('op', 'status', 'part', test.x49part('X49 clip'), 'status', 'ordered'))$$, 'Choose a quote first');
select test.lives('Fleet chooses the cheap one', $$select test.x49p('x49m_fleet', jsonb_build_object('_va', 'fleet', 'op', 'choose', 'quote', (select id from claim_part_quotes where supplier = 'X49 cheap')))$$);
select test.throws('Fleet cannot mark it ordered', $$select test.x49p('x49m_fleet', jsonb_build_object('_va', 'fleet', 'op', 'status', 'part', test.x49part('X49 clip'), 'status', 'ordered'))$$, 'Admin approves an order');
select test.lives('an Admin marks it ordered', $$select test.x49p('x49_admin', jsonb_build_object('op', 'status', 'part', test.x49part('X49 clip'), 'status', 'ordered'))$$);
select test.throws('an ordered part keeps its quote', $$select test.x49p('x49m_fleet', jsonb_build_object('_va', 'fleet', 'op', 'choose', 'quote', (select id from claim_part_quotes where supplier = 'X49 dear')))$$, 'already ordered');
select test.throws('an ordered part keeps its details', $$select test.x49p('x49m_fleet', jsonb_build_object('_va', 'fleet', 'op', 'edit', 'part', test.x49part('X49 clip'), 'name', 'X49 other', 'quantity', 6))$$, 'already ordered');
select test.eq('the list of every claim counts it', (select (r ->> 'to_find') || '/' || (r ->> 'parts') || '/' || (r ->> 'chosen_cents') from jsonb_array_elements(test.x49pr('x49_admin', '{}') -> 'rows') r
  where r ->> 'claim' = (select v ->> 'claim_number' from x49m_k where k = 'claim')), '1/2/2200');
select test.ok('and says which car, for the car filter (7570)', (select app.vehicle_name((r ->> 'vehicle_id')::uuid) = r ->> 'vehicle_name' from jsonb_array_elements(test.x49pr('x49_admin', '{}') -> 'rows') r
  where r ->> 'claim' = (select v ->> 'claim_number' from x49m_k where k = 'claim')));
select test.eq('only the server runs the part finder', (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and p.proname in ('claim_parts_of', 'claim_parts_read', 'claim_part_do')
  and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))), 0::bigint);

-- edit 27: the monthly sync: once on the sync day, a To do and an email, Mark synced, a missed month
update program_settings set money_sync_day = 3;
select test.eq('before the sync day: nothing', app.money_sync_tick(timestamptz '2027-03-02 10:00 America/Toronto'), 0);
select test.eq('on the sync day: raised once', app.money_sync_tick(timestamptz '2027-03-03 10:00 America/Toronto') || '/' || app.money_sync_tick(timestamptz '2027-03-04 10:00 America/Toronto'), '1/0');
select test.eq('the To do names the unmatched count when there is one and the email goes to the Admins at once', (select ((t.detail like '%not matched to a booking yet%') = (app.money_in_unmatched_count() > 0)) || '/' ||
  app.admin_email_now('admin_money_sync_due', '{}', null) from tasks t where t.dedupe_key = 'money_sync:2027-02'), 'true/true');
select test.eq('a month not marked synced shows as missed next month', (select app.money_sync_tick(timestamptz '2027-04-03 10:00 America/Toronto') || '/' ||
  (test.x49m('x49_fin', 'money_sync', '{}') -> 'missed' -> 0 ->> 'month')), '1/2027-02');
select test.lives('Mark synced', $$select test.x49m('x49_fin', 'money_sync_done', '{"month": "2027-02"}')$$);
select test.eq('marked: its To do is done and nothing is missed', (select t.status from tasks t where t.dedupe_key = 'money_sync:2027-02') || '/' ||
  jsonb_array_length(test.x49m('x49_fin', 'money_sync', '{}') -> 'missed'), 'done/0');
select test.throws('customer service cannot mark it', $$select app.money_sync_done(test.id('x49_cs'), '{"month": "2027-03"}')$$, 'Finance or an Admin');
select test.eq('only the server runs the new money functions', (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'app' and p.proname in ('money_in_record', 'money_in_match', 'money_in_set_aside', 'money_in_unmatched', 'company_claim_save', 'company_claim_item', 'invoice_save', 'invoice_send',
    'expense_fix', 'expense_month', 'money_sync_tick', 'money_sync_done', 'money_sync_state', 'receipt_inbox_list', 'receipt_inbox_done', 'receipt_sender')
    and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))), 0::bigint);

-- 6463: receipts sent in by email or text: only a staff member's own address, stored under them, once per message and file
create temp table x49m_ri as select (select email from users where id = test.id('x49m_fleet')) as email,
  'expenses/2026/' || test.id('x49m_fleet') || '/' || gen_random_uuid() || '.jpg' as path;
grant all on x49m_ri to public;
select test.eq('an unknown sender: nothing is kept', public.server_receipt_inbox_add(jsonb_build_object('from', 'stranger@example.test', 'files', jsonb_build_array(jsonb_build_object('path', (select path from x49m_ri), 'mime', 'image/jpeg')))) ->> 'reason', 'unknown_sender');
select test.eq('a photo outside the sender''s own folder is not listed', public.server_receipt_inbox_add(jsonb_build_object('from', (select email from x49m_ri),
  'files', jsonb_build_array(jsonb_build_object('path', 'expenses/2026/' || test.id('x49_fin') || '/' || gen_random_uuid() || '.jpg', 'mime', 'image/jpeg')))) ->> 'added', '0');
select test.eq('the staff member''s own email: listed once, the same message again adds nothing', (public.server_receipt_inbox_add(jsonb_build_object('from', upper((select email from x49m_ri)), 'subject', 'Gas',
  'message_ref', 'x49m-msg', 'files', jsonb_build_array(jsonb_build_object('path', (select path from x49m_ri), 'mime', 'image/jpeg', 'sha256', repeat('a', 64))))) ->> 'added') || '/' ||
  (public.server_receipt_inbox_add(jsonb_build_object('from', (select email from x49m_ri), 'message_ref', 'x49m-msg', 'files', jsonb_build_array(jsonb_build_object('path',
    'expenses/2026/' || test.id('x49m_fleet') || '/' || gen_random_uuid() || '.jpg', 'mime', 'image/jpeg', 'sha256', repeat('a', 64))))) ->> 'added'), '1/0');
select test.eq('the sender and Finance see it, customer service does not', jsonb_array_length(app.receipt_inbox_list(test.id('x49m_fleet'))) || '/' ||
  jsonb_array_length(app.receipt_inbox_list(test.id('x49_fin'))) || '/' || jsonb_array_length(app.receipt_inbox_list(test.id('x49_cs'))), '1/1/0');
select test.throws('it closes only with a logged expense', $$select app.receipt_inbox_done(test.id('x49m_fleet'), jsonb_build_object('id', (select id from receipt_inbox where photo_path = (select path from x49m_ri))))$$, 'Log the expense first');
select test.throws('customer service cannot close it', $$select app.receipt_inbox_done(test.id('x49_cs'), jsonb_build_object('id', (select id from receipt_inbox where photo_path = (select path from x49m_ri)), 'discard', true))$$, 'sender, Finance or an Admin');
select test.eq('the sender logs it', (select app.receipt_inbox_done(test.id('x49m_fleet'), jsonb_build_object('id', r.id, 'expense_entry_id', (select (v ->> 'id') from x49m_k where k = 'r1'))) ->> 'ok'
  from receipt_inbox r where r.photo_path = (select path from x49m_ri)), 'true');
select test.eq('and it is no longer waiting', jsonb_array_length(app.receipt_inbox_list(test.id('x49m_fleet'))), 0);

-- 7448 (REQ-1298): an invoice from a booking or a claim knows who it is for; cash recorded on an invoice counts as money in with its
-- HST; an invoice with a payment on it is not voided over the money; the totals are the list's
select test.eq('from a booking: the renter', test.x49m('x49_fin', 'invoices', '{"prefill": {"booking": "x49m-1"}}') ->> 'to_name', (select legal_name from renters where id = test.id('renter:x49m_r')));
update company_claims set recover_from = 'owner' where claim_number = (select v ->> 'claim_number' from x49m_k where k = 'claim');
select test.eq('from a claim recovered from the owner: the owner', test.x49m('x49_fin', 'invoices', jsonb_build_object('prefill', jsonb_build_object('claim', (select v ->> 'claim_number' from x49m_k where k = 'claim')))) ->> 'to_email',
  (select o.email from owners o join vehicles v on v.owner_id = o.id where v.id = test.id('vehicle:X49MA')));
update company_claims set recover_from = 'insurer' where claim_number = (select v ->> 'claim_number' from x49m_k where k = 'claim');
select test.eq('from a claim recovered from the insurer: nobody is guessed', test.x49m('x49_fin', 'invoices', jsonb_build_object('prefill', jsonb_build_object('claim', (select v ->> 'claim_number' from x49m_k where k = 'claim')))), '{}'::jsonb);
insert into x49m_k select 'fd0', app.finance_dashboard(test.id('x49_fin'), '{}');
insert into x49m_k select 'cash', test.x49m('x49_fin', 'invoice_save', jsonb_build_object('to_name', 'X49 Cash', 'to_email', 'x49cash@example.test', 'booking', 'X49M-2',
  'lines', jsonb_build_array(jsonb_build_object('description', 'Cleaning', 'quantity', 3, 'unit_cents', 3333, 'hst', true), jsonb_build_object('description', 'Discount', 'quantity', 1, 'unit_cents', -1005, 'hst', false))));
update x49m_k set v = test.x49m('x49_fin', 'invoice_send', jsonb_build_object('id', v ->> 'id')) where k = 'cash';
select app.partner_invoice_pay(test.id('x49_fin'), jsonb_build_object('id', (select v ->> 'id' from x49m_k where k = 'cash'), 'amount_cents', 5000, 'method', 'cash'));
insert into x49m_k select 'fd1', app.finance_dashboard(test.id('x49_fin'), '{}');
select test.eq('the dashboard: the cash is money in, the HST is owed, the twelve months have it too', (select concat_ws('/',
    (b.v #>> '{money_in,month_invoices_cents}')::bigint - (a.v #>> '{money_in,month_invoices_cents}')::bigint, (b.v #>> '{hst,collected,invoices}')::bigint - (a.v #>> '{hst,collected,invoices}')::bigint,
    (b.v #>> '{hst,owed_cents}')::bigint - (a.v #>> '{hst,owed_cents}')::bigint, (b.v #>> '{pnl,11,in_cents}')::bigint - (a.v #>> '{pnl,11,in_cents}')::bigint)
  from x49m_k a, x49m_k b where a.k = 'fd0' and b.k = 'fd1'), '5000/1300/1300/5000');
select test.eq('the totals are those of the booking shown', (select concat_ws('/', t #>> '{totals,invoiced_cents}', t #>> '{totals,received_cents}', t #>> '{totals,outstanding_cents}', jsonb_array_length(t -> 'rows'))
  from (select test.x49m('x49_fin', 'invoices', '{"booking": "X49M-2"}') t) x), '10294/5000/5294/1');
select test.throws('an invoice with cash on it is not voided over the money', $$select app.partner_invoice_void(test.id('x49_fin'), jsonb_build_object('id', (select v ->> 'id' from x49m_k where k = 'cash'), 'reason', 'x'))$$, 'Void the payment first');
select app.partner_invoice_pay(test.id('x49_fin'), jsonb_build_object('id', (select v ->> 'id' from x49m_k where k = 'cash'), 'void_payment', (select p.id from partner_invoice_payments p where p.invoice_id = (select (v ->> 'id')::uuid from x49m_k where k = 'cash'))));
select test.lives('the payment voided first: then it is voided', $$select app.partner_invoice_void(test.id('x49_fin'), jsonb_build_object('id', (select v ->> 'id' from x49m_k where k = 'cash'), 'reason', 'x'))$$);
insert into x49m_k select 'fd2', app.finance_dashboard(test.id('x49_fin'), '{}');
insert into referral_partners (id, kind, business_name, contact_name, email, referral_code) values (test.id('x49m_partner'), 'body_shop', 'X49 Collision', 'Sam X49', 'x49.partner@example.test', 'X49MPART');
insert into payouts (payee_type, referral_partner_id, kind, amount_cents, status, scheduled_for, approved_by, paid_at) select 'referral_partner', test.id('x49m_partner'), 'partner_commission', 70000, 'paid', app.today(), test.id('x49_admin'), now();
insert into x49m_k select 'fd3', app.finance_dashboard(test.id('x49_fin'), '{}');
select test.eq('a commission transfer to a partner is not a second cost beside the commission', (select (b.v #>> '{pnl,11,payouts_cents}')::bigint - (a.v #>> '{pnl,11,payouts_cents}')::bigint from x49m_k a, x49m_k b where a.k = 'fd2' and b.k = 'fd3'), 0::bigint);

-- 7413 (REQ-1285): a chauffeur booking is billed by card with no licence, ID or date of birth, and confirms when paid
insert into chauffeur_vehicles (name, slug, kind, passengers, sheet_2h_cents, sheet_3plus_cents) values ('X49 Cullinan', 'x49-cullinan', 'chauffeur_only', 4, 60000, 50000);
create temp table x49m_ch as select jsonb_build_object('vehicle', 'x49 cullinan', 'name', 'X49 Wedding', 'email', 'x49-wed@example.test', 'date', app.today() + 12, 'start_time', '00:30',
  'pickup_address', '1 X49 Road, Vaughan', 'amount_cents', 100000) p;
grant all on x49m_ch to public;
select test.throws('customer service cannot bill a chauffeur booking', $$select test.x49m('x49_cs', 'chauffeur_bill', (select p from x49m_ch))$$, 'Finance or an Admin');
insert into x49m_k select 'ch', test.x49m('x49_admin', 'chauffeur_bill', (select p from x49m_ch));
select test.eq('billed: HST added, emailed, quoted', (select (v ->> 'total_cents') || '/' || (v ->> 'emailed_to') || '/' || (v ->> 'status') from x49m_k where k = 'ch'), '113000/x49-wed@example.test/quoted');
select test.eq('the link is the invoice pay page', (select (v ->> 'pay_url') like '%/pay/invoice/%' from x49m_k where k = 'ch'), true);
select pg_sleep(1.1);
select test.eq('billing it again resends the same invoice', (select test.x49m('x49_admin', 'chauffeur_bill', jsonb_build_object('request', v ->> 'reference')) ->> 'invoice_number' = v ->> 'invoice_number' from x49m_k where k = 'ch'), true);
select pg_sleep(1.1);
select test.eq('a corrected address is the one it goes to', (select test.x49m('x49_admin', 'chauffeur_bill', jsonb_build_object('request', v ->> 'reference', 'email', 'x49-right@example.test')) ->> 'emailed_to' from x49m_k where k = 'ch'), 'x49-right@example.test');
select test.throws('another price needs the invoice voided', $$select test.x49m('x49_admin', 'chauffeur_bill', jsonb_build_object('request', (select v ->> 'reference' from x49m_k where k = 'ch'), 'amount_cents', 5000))$$, 'void it first');
-- 7458 (REQ-1309): a client who cannot pay on the link: one urgent To do and one alert each 30 minutes, closed when it is paid
select app.invoice_pay_trouble(i.view_token, x.r, x.at) from partner_invoices i, (values ('The card window stayed empty', '2026-12-01 10:01-05'::timestamptz), ('The card was refused', '2026-12-01 10:09-05')) x (r, at)
 where i.invoice_number = (select v ->> 'invoice_number' from x49m_k where k = 'ch');
create temp view x49m_trouble as select t.*, i.invoice_number, i.view_token from tasks t join partner_invoices i on i.id = t.related_id
 where t.task_type = 'invoice_pay_trouble' and i.invoice_number = (select v ->> 'invoice_number' from x49m_k where k = 'ch');
select test.eq('card trouble on an invoice link: one urgent Finance To do naming the chauffeur booking', (select string_agg(queue || '/' || priority || '/' || status || '/'
  || (title = (select v ->> 'reference' from x49m_k where k = 'ch') || ' ' || invoice_number || ': the client cannot pay by card'), ' ') from x49m_trouble), 'finance/urgent/open/true');
select test.eq('...one alert for both tries', (select count(*) from app_events where code = 'staff_alert_urgent' and payload ->> 'rule' = 'invoice_pay_trouble'
  and payload ->> 'invoice_number' = (select v ->> 'invoice_number' from x49m_k where k = 'ch')), 1::bigint);
select test.eq('...the client''s email goes with the payment', (select public.server_invoice_payer(view_token) ->> 'email' from x49m_trouble), 'x49-right@example.test');
select test.eq('...an unknown link raises nothing', app.invoice_pay_trouble(gen_random_uuid(), 'x') is null, true);
select test.ok('...browsers can call neither', not exists (select 1 from unnest(array['anon', 'authenticated']) r, unnest(array['public.server_invoice_pay_trouble(uuid, text)', 'public.server_invoice_payer(uuid)']) f
  where has_function_privilege(r, f, 'execute')));
update partner_invoices set paid_cents = total_cents where invoice_number = (select v ->> 'invoice_number' from x49m_k where k = 'ch');
select test.eq('paid: the card trouble To do is closed', (select status from x49m_trouble), 'done');
select test.eq('paid: the chauffeur booking is confirmed', (select status from chauffeur_requests where reference = (select v ->> 'reference' from x49m_k where k = 'ch')), 'confirmed');
insert into x49m_k select 'ch2', test.x49m('x49_admin', 'chauffeur_bill', (select p || '{"name": "X49 Called off"}'::jsonb from x49m_ch));
update chauffeur_requests set status = 'cancelled' where reference = (select v ->> 'reference' from x49m_k where k = 'ch2');
select test.eq('called off: the unpaid invoice is void', (select status from partner_invoices where invoice_number = (select v ->> 'invoice_number' from x49m_k where k = 'ch2')), 'void');
select test.eq('the connector tool goes to it', app.api_action('chauffeur_booking') ->> 'name', 'chauffeur_bill');

-- 6579 (REQ-890): the WhatsApp number of an active staff member names that person; any other number names nobody; the browser roles cannot ask
update users set phone = '+14165550931' where id = test.id('x49m_fleet');
select test.eq('WhatsApp: a staff number names its person', public.server_wa_sender('1 (416) 555-0931'), test.id('x49m_fleet'));
select test.eq('WhatsApp: an unknown number names nobody', public.server_wa_sender('+14165550199') is null, true);
select test.eq('WhatsApp: a browser session cannot ask', has_function_privilege('authenticated', 'public.server_wa_sender(text)', 'execute') or has_function_privilege('anon', 'public.server_wa_sender(text)', 'execute'), false);
