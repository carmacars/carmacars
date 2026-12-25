-- 99: an Admin waives all or part of a deposit at any time, with a note (migration 5575, REQ-575, REQ-726). Fixtures start with "wd".
select test.suite('99 REQ-575 waive a deposit any time');
select test.mk_user('wd_admin', 'admin');
select test.mk_user('wd_cs', 'va', 'cs');
select test.mk_owner('wd_o');
select test.mk_vehicle('WDA', 'wd_o');
select test.mk_vehicle('WDB', 'wd_o');
select test.mk_vehicle('WDC', 'wd_o');
select test.mk_renter('wd_r');
create or replace function test.wd_at(p_hours int) returns text language sql as $$
  select to_char((now() + make_interval(hours => p_hours)) at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI') $$;
create or replace function test.wd(p_n text) returns bookings language sql as $$ select * from bookings where booking_number = p_n $$;
create or replace function test.wd_do(p_by text, p jsonb) returns jsonb language sql as $$ select app.door(test.id(p_by), 'aal2', 'admin_do', 'waive_deposit', p) $$;

-- 1. a request (booking steps not done): the whole deposit, no longer refused
select test.mk_booking('CC-WD1', 'WDA', 'wd_r', test.wd_at(30), test.wd_at(80), 'requested');
update bookings set deposit_cents = 30000, deposit_pay_method = 'card' where booking_number = 'CC-WD1';
select test.throws('only an Admin waives', $$select test.wd_do('wd_cs', '{"booking": "CC-WD1", "reason": "Regular customer"}')$$, 'Only an Admin');
select test.throws('with a reason of 5 characters or more', $$select test.wd_do('wd_admin', '{"booking": "CC-WD1", "reason": "ok"}')$$, '5 characters');
select test.throws('not more than is owed', $$select test.wd_do('wd_admin', '{"booking": "CC-WD1", "reason": "Regular customer", "amount_cents": 90000}')$$, 'At most');
select test.throws('a part of a credit card deposit is not waived', $$select test.wd_do('wd_admin', '{"booking": "CC-WD1", "reason": "Regular customer", "amount_cents": 10000}')$$, 'credit card');
select test.eq('all of it on a request: the whole-deposit waiver', test.wd_do('wd_admin', '{"booking": "CC-WD1", "reason": "Regular customer"}') ->> 'whole', 'true');
select test.eq('kept: who, why, the amount waived; the deposit becomes 0',
  (select deposit_cents || '/' || deposit_waived_cents || '/' || (deposit_waived_by = test.id('wd_admin')) || '/' || deposit_waived_reason from bookings where booking_number = 'CC-WD1'),
  '0/30000/true/Regular customer');
select test.eq('in the booking history and the audit log',
  (select count(*) from booking_events where booking_id = (test.wd('CC-WD1')).id and kind = 'deposit_waived') || '/' ||
  (select count(*) from audit_log where action = 'deposit_waive' and entity_id = (test.wd('CC-WD1')).id::text), '1/1');
select test.throws('given once', $$select test.wd_do('wd_admin', '{"booking": "CC-WD1", "reason": "Regular customer"}')$$, 'already waived');

-- 2. on the road with an e-Transfer deposit below the 2x rule: the difference is waived, nothing is owed after
select test.mk_booking('CC-WD2', 'WDB', 'wd_r', test.wd_at(-30), test.wd_at(80), 'confirmed');
update bookings set deposit_cents = 30000, deposit_pay_method = 'e_transfer' where booking_number = 'CC-WD2';
insert into deposits (booking_id, amount_cents, method, paid_method, status, taken_at, captured_cents)
values ((test.wd('CC-WD2')).id, 30000, 'offline', 'e_transfer', 'captured', now() - interval '1 day', 30000);
select test.eq('before: $600 asked by e-Transfer, $300 taken, $300 owed', (select (s ->> 'required_cents') || '/' || (s ->> 'owed_cents') from (select app.deposit_state((test.wd('CC-WD2')).id) s) x), '60000/30000');
select test.eq('the difference by default', (select (r ->> 'waived_cents') || '/' || (r ->> 'whole') || '/' || (r ->> 'still_owed_cents')
  from (select test.wd_do('wd_admin', '{"booking": "CC-WD2", "reason": "Staff took $300 by e-Transfer below the 2x rule"}') r) x), '30000/false/0');
select test.eq('after: nothing owed, the e-Transfer request asks for no deposit, the taken deposit stands',
  (select (app.deposit_state((test.wd('CC-WD2')).id) ->> 'owed_cents') || '/' || (app.etransfer_owed((test.wd('CC-WD2')).id) ->> 'deposit_cents') || '/' || (test.wd('CC-WD2')).deposit_cents
     || '/' || ((test.wd('CC-WD2')).deposit_waived_at is null)), '0/0/30000/true');
select test.eq('the history line says the part and the reason (staff only)', (select note from booking_events where booking_id = (test.wd('CC-WD2')).id and kind = 'deposit_waived'),
  'Deposit waived in part: $300.00 of $600.00 (Staff took $300 by e-Transfer below the 2x rule)');
select test.throws('nothing more to waive', $$select test.wd_do('wd_admin', '{"booking": "CC-WD2", "reason": "Again please"}')$$, 'Nothing is owed');

-- 3. a part, while waiting for payment, by e-Transfer (nothing taken yet)
select test.mk_booking('CC-WD3', 'WDC', 'wd_r', test.wd_at(30), test.wd_at(80), 'pending_payment');
update bookings set deposit_cents = 30000, deposit_pay_method = 'e_transfer' where booking_number = 'CC-WD3';
insert into etransfer_requests (booking_id, rental_cents, deposit_cents, total_cents, e_transfer_email, message, source)
values ((test.wd('CC-WD3')).id, 20000, 60000, 80000, 'pay@example.test', 'CC-WD3', 'staff');
select test.eq('$100 of $600 waived: $500 asked', (select (test.wd_do('wd_admin', '{"booking": "CC-WD3", "reason": "Agreed with the renter", "amount_cents": 10000}') ->> 'still_owed_cents')), '50000');
select test.eq('the e-Transfer owed is $500 for the deposit, and the open request says $500 (total $700), no new request',
  (app.etransfer_owed((test.wd('CC-WD3')).id) ->> 'deposit_cents') || '/' || (select string_agg(deposit_cents || ':' || total_cents || ':' || status, ',') from etransfer_requests where booking_id = (test.wd('CC-WD3')).id),
  '50000/50000:70000:open');

-- 4. not on an ended booking
update bookings set status = 'cancelled' where booking_number = 'CC-WD3';
select test.throws('a cancelled booking has no deposit to waive', $$select test.wd_do('wd_admin', '{"booking": "CC-WD3", "reason": "Agreed with the renter"}')$$, 'no deposit to waive');

-- 4b. 6391 (REQ-864, CC-10821; WDC is free again, CC-WD3 is cancelled): a $0 deposit still needs the Admin's waiver to hand the car over; the waiver is now given
select test.mk_booking('CC-WD5', 'WDC', 'wd_r', test.wd_at(30), test.wd_at(80), 'confirmed');
update bookings set deposit_cents = 0 where booking_number = 'CC-WD5';
select test.eq('a $0 deposit: the whole-deposit waiver is recorded with who and why',
  (test.wd_do('wd_admin', '{"booking": "CC-WD5", "reason": "No deposit agreed, car already out"}') ->> 'whole') || '/' ||
  ((test.wd('CC-WD5')).deposit_waived_by = test.id('wd_admin')) || '/' || (test.wd('CC-WD5')).deposit_waived_reason, 'true/true/No deposit agreed, car already out');

-- 5. 5576: staff ask, an Admin approves or declines
select test.mk_user('wd_sales', 'va', 'sales');
select test.mk_vehicle('WDD', 'wd_o');
select test.mk_booking('CC-WD4', 'WDD', 'wd_r', test.wd_at(30), test.wd_at(80), 'confirmed');
update bookings set deposit_cents = 30000, deposit_pay_method = 'e_transfer' where booking_number = 'CC-WD4';
create or replace function test.wd_ask(p jsonb) returns jsonb language sql as $$ select app.deposit_waive_request(test.id('wd_sales'), p) $$;
select test.throws('a renter cannot ask', $$select app.deposit_waive_request(test.id('wd_r'), '{"booking": "CC-WD4", "reason": "Please waive it"}')$$, 'Only staff');
select test.throws('staff cannot waive directly', $$select app.deposit_waive(test.id('wd_sales'), '{"booking": "CC-WD4", "reason": "Regular customer"}')$$, 'Only an Admin');
select test.throws('not more than is owed', $$select test.wd_ask('{"booking": "CC-WD4", "reason": "Regular customer", "amount_cents": 70000}')$$, 'At most');
select test.eq('Sales asks for $200', test.wd_ask('{"booking": "CC-WD4", "reason": "Regular customer, agreed by phone", "amount_cents": 20000}') ->> 'status', 'open');
select test.throws('one open request a booking', $$select test.wd_ask('{"booking": "CC-WD4", "reason": "Asking again"}')$$, 'already waits');
select test.eq('the Admins get a To do and an alert; nothing is waived yet',
  (select count(*) from tasks where task_type = 'deposit_waive_request' and booking_id = (test.wd('CC-WD4')).id and status not in ('done', 'cancelled')) || '/' ||
  (select count(*) from app_events where payload ->> 'rule' = 'deposit_waive_request' and entity_id = (test.wd('CC-WD4')).id) || '/' ||
  (app.deposit_state((test.wd('CC-WD4')).id) ->> 'required_cents'), '1/1/60000');
select test.eq('the Money tab reads it', app.deposit_waive_requests_view(test.id('wd_sales'), '{"booking": "CC-WD4"}') #>> '{0,amount_cents}', '20000');
select test.throws('staff cannot decide', $$select app.deposit_waive_decide(test.id('wd_sales'), jsonb_build_object('booking', 'CC-WD4', 'approve', true))$$, 'Only an Admin');
select test.throws('a decline needs a reason', $$select app.door(test.id('wd_admin'), 'aal2', 'admin_do', 'deposit_waive_decide', jsonb_build_object('booking', 'CC-WD4', 'approve', false))$$, '5 characters');
select test.eq('the Admin approves: $200 waived',
  (select (r ->> 'status') || '/' || (r #>> '{waive,waived_cents}')
     from (select app.door(test.id('wd_admin'), 'aal2', 'admin_do', 'deposit_waive_decide', jsonb_build_object('booking', 'CC-WD4', 'approve', true)) r) x), 'approved/20000');
select test.eq('$400 asked by e-Transfer now', app.deposit_state((test.wd('CC-WD4')).id) ->> 'required_cents', '40000');
select test.eq('the To do is done, the asker is alerted, the history names who asked',
  (select count(*) from tasks where task_type = 'deposit_waive_request' and booking_id = (test.wd('CC-WD4')).id and status not in ('done', 'cancelled')) || '/' ||
  (select count(*) from app_events where payload ->> 'rule' = 'deposit_waive_decided' and entity_id = (test.wd('CC-WD4')).id) || '/' ||
  (select count(*) from booking_events where booking_id = (test.wd('CC-WD4')).id and kind = 'deposit_waived' and note like '%Asked by%'), '0/1/1');
select test.eq('Sales asks again and the Admin declines with a reason', (select app.deposit_waive_decide(test.id('wd_admin'), jsonb_build_object('request',
  test.wd_ask('{"booking": "CC-WD4", "reason": "The rest too please"}') ->> 'id', 'approve', false, 'reason', 'The renter pays the rest')) ->> 'status'), 'declined');
select test.eq('declined: nothing more waived', app.deposit_state((test.wd('CC-WD4')).id) ->> 'required_cents', '40000');

-- 6. 7596 (REQ-726): what staff accepted below the 2x rule is waived by itself once the car went out; what is still to be paid is not
select test.mk_vehicle('WDS' || i, 'wd_o') from generate_series(1, 9) i;
set session_replication_role = replica;
insert into bookings (booking_number, vehicle_id, renter_id, owner_id, booking_type, status, pickup_at, return_at, handed_over_at, deposit_cents, deposit_pay_method, management_mode,
  company_share_bps, original_return_at, billable_days, daily_rate_cents, weekend_rate_cents, weekly_rate_cents, monthly_rate_cents, overage_cents_per_km, rental_charge_cents, km_allowance_per_day, km_allowance_total, owner_visibility, rate_applied)
select 'CC-WDS' || i, test.id('vehicle:WDS' || i), b.renter_id, b.owner_id, b.booking_type, (case i when 1 then 'returned' when 2 then 'confirmed' else 'on_rent' end)::booking_status,
       now() - interval '3 days', now() + interval '3 days', case i when 2 then null when 3 then now() - interval '2 hours' else now() - interval '3 days' end, 30000, 'e_transfer', b.management_mode,
       b.company_share_bps, now() + interval '3 days', 6, b.daily_rate_cents, b.weekend_rate_cents, b.weekly_rate_cents, b.monthly_rate_cents, b.overage_cents_per_km, b.rental_charge_cents, b.km_allowance_per_day, 6 * b.km_allowance_per_day, b.owner_visibility, b.rate_applied
  from bookings b, generate_series(1, 9) i where b.booking_number = 'CC-WD2';
insert into deposits (booking_id, amount_cents, method, paid_method, status, taken_at, captured_cents)
select b.id, 30000, 'offline', case when b.booking_number = 'CC-WDS4' then 'cash' else 'e_transfer' end, 'captured', now() - interval '3 days', 30000 from bookings b where b.booking_number like 'CC-WDS%';
insert into deposit_waive_requests (booking_id, reason, requested_by, status, decided_by, decided_at, decision_note)
values ((test.wd('CC-WDS5')).id, 'Regular customer', test.id('wd_sales'), 'declined', test.id('wd_admin'), now(), 'The renter pays the rest');
insert into tasks (queue, task_type, title, status, booking_id) values ('finance', 'etransfer_check', 'Check e-Transfer', 'open', (test.wd('CC-WDS6')).id);
-- 7 and 9: the deposit was raised after it was taken (on the booking, and in a staff edit); 8: an Admin set the offline deposit by hand
insert into booking_events (booking_id, kind, note, details, actor_type, created_at)
values ((test.wd('CC-WDS7')).id, 'adjusted', 'Deposit raised', '{"deposit_before": 20000, "deposit_after": 30000}', 'staff', now() - interval '1 day');
update bookings set debit_deposit_cents = 60000 where booking_number = 'CC-WDS8';
insert into booking_staff_edits (booking_id, edited_by, edited_at, booking_status, reason, told_renter, changes, before, after)
values ((test.wd('CC-WDS9')).id, test.id('wd_admin'), now() - interval '1 day', 'on_rent', 'More risk', false, '[{"field": "deposit_cents", "before": 20000, "after": 30000}]', '{}', '{}');
set session_replication_role = default;
create temp table wd_mail as select count(*) n from notification_outbox;
create temp table wd_short as select app.deposit_short_waive() r;
select test.eq('REQ-726: waived on the returned booking and the cash one on the road; not before the pickup, not on the first day, not after an Admin declined, not with an e-Transfer to check, not when an Admin set or raised the deposit',
  (select string_agg((x ->> 'booking') || '=' || (x ->> 'waived_cents'), ',' order by x ->> 'booking') from wd_short, jsonb_array_elements(r) x where x ->> 'booking' like 'CC-WDS%'), 'CC-WDS1=30000,CC-WDS4=30000');
select test.eq('...nothing is owed, the $300 taken stands and is not waived itself',
  (select string_agg((s ->> 'owed_cents') || '/' || (s ->> 'taken_cents') || '/' || b.deposit_cents || '/' || (b.deposit_waived_at is null), ',' order by b.booking_number)
     from bookings b, app.deposit_state(b.id) s where b.booking_number in ('CC-WDS1', 'CC-WDS4')), '0/30000/30000/true,0/30000/30000/true');
select test.eq('...the others still owe the difference', (select string_agg(s ->> 'owed_cents', ',') from bookings b, app.deposit_state(b.id) s
  where b.booking_number in ('CC-WDS2', 'CC-WDS3', 'CC-WDS5', 'CC-WDS6', 'CC-WDS7', 'CC-WDS8', 'CC-WDS9')), '30000,30000,30000,30000,30000,30000,30000');
select test.eq('...with the reason on the history (by the system) and in the audit log, and nothing sent',
  (select note || '/' || actor_type from booking_events where booking_id = (test.wd('CC-WDS1')).id and kind = 'deposit_waived') || '/' ||
  (select after ->> 'reason' from audit_log where action = 'deposit_waive' and entity_id = (test.wd('CC-WDS1')).id::text) || '/' ||
  ((select count(*) from notification_outbox) - (select n from wd_mail)),
  'Deposit waived in part: $300.00 of $600.00 (accepted below 2x by staff)/system/accepted below 2x by staff/0');
select test.eq('...a second run waives nothing more', (select count(*) from jsonb_array_elements(app.deposit_short_waive()) x where x ->> 'booking' like 'CC-WDS%'), 0::bigint);
select test.eq('...the job is the server''s only', has_function_privilege('authenticated', 'app.deposit_short_waive(timestamptz)', 'execute'), false);
