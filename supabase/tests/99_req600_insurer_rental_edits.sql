-- 99: The partner's edits to Insurance replacements (migration 5560, REQ-600 to 605, REQ-607, REQ-646): View PDF prints the latest edit,
-- a past return keeps the rental open and saves on Add and Extend, a typed car needs no plate, a total instead of the rate,
-- the claim status in the list, and a rental with no renter email or phone. Fixtures start with "rq6".
select test.suite('99 req600 insurer rental edits');
select set_config('app.paper_fixture', 'on', false);

select test.mk_user('rq6_admin', 'admin');
select test.mk_user('rq6_fin', 'va', 'finance');
select test.mk_user('rq6_cs', 'va', 'cs');
create table test.rq6 (k text primary key, v jsonb);
grant select on test.rq6 to authenticated, service_role;
create function test.rq6v(p text) returns jsonb language sql stable as $$ select v from test.rq6 where k = p $$;
create function test.rq6b(p text) returns bookings language sql stable security definer as $$ select * from bookings where booking_number = test.rq6v(p) ->> 'booking_number' $$;
create function test.rq6i(p text) returns insurer_invoices language sql stable security definer as $$ select * from insurer_invoices where booking_id = (test.rq6b(p)).id order by created_at desc limit 1 $$;
insert into insurers (name, billing_email) values ('Rq6 Example Mutual', 'claims.rq6@example.test');
insert into test.rq6 select 'ins', to_jsonb((select id from insurers where name = 'Rq6 Example Mutual'));
insert into test.rq6 select 'car', app.vehicle_add(test.id('rq6_admin'), jsonb_build_object('supply_type', 'company', 'vin', '3VWCX7BU0RM005560',
  'plate', 'RQS556', 'year', 2024, 'make', 'Volkswagen', 'model', 'Jetta', 'rates', jsonb_build_object('daily', 10000, 'weekend', 10000, 'weekly', 70000, 'monthly', 300000, 'deposit', 0)));
create function test.rq6new(p jsonb) returns jsonb language sql as $$
  select jsonb_build_object('renter_name', 'Rae Example', 'insurer_id', test.rq6v('ins') #>> '{}', 'claim_number', 'RQ6-1',
    'pickup_at', date_trunc('hour', now()) + interval '2 days', 'return_at', date_trunc('hour', now()) + interval '12 days') || p $$;

-- ================================================================ REQ-601, REQ-602, REQ-603: past dates, a car with no plate
insert into test.rq6 select 'past', app.door(test.id('rq6_cs'), 'aal2', 'ops_do', 'insurer_rental_create', test.rq6new(jsonb_build_object(
  'claim_number', 'RQ6-PAST', 'pickup_at', date_trunc('hour', now()) - interval '20 days', 'return_at', date_trunc('hour', now()) - interval '6 days',
  'car', jsonb_build_object('year', 2025, 'make', 'Toyota', 'model', 'Corolla'), 'daily_rate_cents', 5000)));
select test.eq('REQ-601/602: customer service adds a rental whose return has passed; it stays open (on trip), not closed',
  ((test.rq6b('past')).status, (test.rq6b('past')).added_mode)::text, '(on_rent,in_progress)');
select test.eq('REQ-603: a car typed in with no plate saves (year, make, model)', (select (v.year, v.make, v.model, v.plate is null, v.outside_fleet)::text from vehicles v where v.id = (test.rq6b('past')).vehicle_id),
  '(2025,Toyota,Corolla,t,t)');
select test.eq('REQ-601: the list shows it on rent, not returned', (select e ->> 'stage' from jsonb_array_elements(app.insurer_rentals_json(test.id('rq6_cs'), '{"q": "rq6-past"}') -> 'rows') e), 'on_rent');
select test.throws('the return still comes after the pickup', $$select app.insurer_rental_create(test.id('rq6_cs'), test.rq6new(jsonb_build_object('pickup_at', now() - interval '2 days', 'return_at', now() - interval '3 days',
  'car', '{"year": 2025, "make": "Kia", "model": "Soul"}'::jsonb)))$$, '%return after the pickup%');
select test.throws('a typed car still needs its make', $$select app.insurer_rental_create(test.id('rq6_cs'), test.rq6new('{"car": {"year": 2025, "model": "Soul"}}'))$$, '%year, make and model%');
select test.eq('the date phase outside an insurance replacement is unchanged: a passed return is a past rental',
  app.manual_rental_phase(now() - interval '3 days', now() - interval '1 day'), 'past');
select app.insurer_rental_extend(test.id('rq6_cs'), jsonb_build_object('booking', test.rq6v('past') ->> 'booking_number', 'return_at', (test.rq6b('past')).return_at + interval '2 days', 'reason', 'The insurer approved 2 more days'));
select test.eq('REQ-602: Extend moves the return to another date that has already passed, and the rental stays open',
  ((test.rq6b('past')).return_at = date_trunc('hour', now()) - interval '4 days', (test.rq6b('past')).status)::text, '(t,on_rent)');

-- ================================================================ REQ-604: the total instead of the rate a day
insert into test.rq6 select 'tot', app.insurer_rental_create(test.id('rq6_cs'), test.rq6new(jsonb_build_object('claim_number', 'RQ6-TOT',
  'car', jsonb_build_object('year', 2024, 'make', 'Honda', 'model', 'Civic', 'plate', 'RQT 1'), 'total_cents', 100001)));
select test.eq('REQ-604: for a car typed in, the total typed is the rental charge to the cent (no rate a day rounds it)',
  ((test.rq6b('tot')).rental_charge_cents, (test.rq6b('tot')).insurer_authorized_daily_rate_cents)::text, '(100001,)');
select test.eq('REQ-604: the invoice drafted from the booking bills the total typed', (app.insurer_from_booking((test.rq6b('tot')).id) #>> '{lines,0,amount_cents}')::bigint, 100001::bigint);

-- ================================================================ REQ-605: the claim status
select app.door(test.id('rq6_cs'), 'aal2', 'ops_do', 'insurer_rental_update', jsonb_build_object('booking', test.rq6v('tot') ->> 'booking_number', 'claim_status', 'cheque_mailed', 'claim_status_note', 'Cheque mailed'));
select test.eq('REQ-605: the status, its date and note are on the rental', (select (j #>> '{claim,status}', j #>> '{claim,status_note}', (j #>> '{claim,status_at}') is not null)::text
  from app.insurer_rental_json(test.id('rq6_cs'), jsonb_build_object('booking', test.rq6v('tot') ->> 'booking_number')) j), '(cheque_mailed,"Cheque mailed",t)');
select test.eq('REQ-605: and in the list', (select e ->> 'claim_status' from jsonb_array_elements(app.insurer_rentals_json(test.id('rq6_fin'), '{"q": "rq6-tot"}') -> 'rows') e), 'cheque_mailed');
select test.eq('REQ-605: each change is in the claim''s history', (select count(*) from booking_events e where e.booking_id = (test.rq6b('tot')).id and e.kind = 'insurer_claim' and e.note = 'Claim status: cheque mailed: Cheque mailed'), 1::bigint);
select app.insurer_rental_update(test.id('rq6_cs'), jsonb_build_object('booking', test.rq6v('tot') ->> 'booking_number', 'claim_status', null, 'adjuster_name', 'Pat Adjuster'));
select test.eq('REQ-605: cleared, and the other fields of the same save still change', ((test.rq6b('tot')).insurer_claim_status is null, (test.rq6b('tot')).insurer_adjuster_name)::text, '(t,"Pat Adjuster")');
select test.throws('REQ-605: only the five statuses', $$select app.insurer_rental_update(test.id('rq6_cs'), jsonb_build_object('booking', test.rq6v('tot') ->> 'booking_number', 'claim_status', 'payment_issued'))$$, '%call_back, email_sent, negotiating, cheque_mailed or paid%');

-- ================================================================ REQ-600: View PDF prints the latest edit
select app.insurer_invoice_save(test.id('rq6_fin'), jsonb_build_object('booking', test.rq6v('tot') ->> 'booking_number', 'lines', '[{"description": "Replacement rental", "quantity": 10, "rate_cents": 6500}]'::jsonb));
select app.insurer_invoice_send(test.id('rq6_fin'), jsonb_build_object('booking', test.rq6v('tot') ->> 'booking_number', 'email', false));
select app.insurer_invoice_save(test.id('rq6_fin'), jsonb_build_object('booking', test.rq6v('tot') ->> 'booking_number', 'lines', '[{"description": "Replacement rental", "quantity": 12, "rate_cents": 6500}]'::jsonb));
select test.eq('REQ-600: an edit after sending: the invoice still owes the version sent ($734.50)', (test.rq6i('tot')).total_cents, 73450::bigint);
select test.eq('REQ-600: View PDF (the invoice''s own key) prints the edit, as version 2: $881.40',
  (select (f ->> 'total_cents', f ->> 'version', f ->> 'store') from app.pdf_facts('insurer_invoice', ((test.rq6i('tot')).id)::text, test.id('rq6_fin')) f)::text, '(88140,2,false)');
select test.eq('REQ-600: the PDF of version 1 still prints what was sent',
  (select f ->> 'total_cents' from app.pdf_facts('insurer_invoice', ((test.rq6i('tot')).id)::text || ':v1', test.id('rq6_fin')) f), '73450');


-- ================================================================ REQ-859 (6360): notes, call back, cheque mailed and paid
select app.insurer_rental_update(test.id('rq6_cs'), jsonb_build_object('booking', test.rq6v('tot') ->> 'booking_number', 'add_note', 'Adjuster will call back Monday'));
select test.eq('REQ-859: a note is kept with who wrote it and shows newest first',
  (select (j #>> '{notes,0,body}', j #>> '{notes,0,by}' is not null, jsonb_array_length(j -> 'notes'))::text from app.insurer_rental_json(test.id('rq6_cs'), jsonb_build_object('booking', test.rq6v('tot') ->> 'booking_number')) j),
  '("Adjuster will call back Monday",t,1)');
select test.throws('REQ-859: an empty note is refused', $$select app.insurer_rental_update(test.id('rq6_cs'), jsonb_build_object('booking', test.rq6v('tot') ->> 'booking_number', 'add_note', '  '))$$, '%type the note%');
select app.insurer_rental_update(test.id('rq6_cs'), jsonb_build_object('booking', test.rq6v('tot') ->> 'booking_number', 'cheque_mailed_on', '2026-12-05'));
select test.eq('REQ-859: marking the cheque mailed sets the date and the status Cheque mailed',
  ((test.rq6b('tot')).insurer_cheque_mailed_on::text, (test.rq6b('tot')).insurer_claim_status)::text, '(2026-12-05,cheque_mailed)');
select test.throws('REQ-859: customer service cannot mark the cheque arrived (it records money in)', $$select app.insurer_rental_update(test.id('rq6_cs'), jsonb_build_object('booking', test.rq6v('tot') ->> 'booking_number', 'cheque_arrived_on', '2026-12-08'))$$, '%Finance or an Admin%');
select test.throws('REQ-859: the arrival cannot be in the future', $$select app.insurer_rental_update(test.id('rq6_fin'), jsonb_build_object('booking', test.rq6v('tot') ->> 'booking_number', 'cheque_arrived_on', (now() + interval '3 days')::date))$$, '%cannot be in the future%');
select test.eq('REQ-859: a part payment by cheque leaves the invoice part paid and the status Cheque mailed',
  (select (app.insurer_rental_update(test.id('rq6_fin'), jsonb_build_object('booking', test.rq6v('tot') ->> 'booking_number', 'cheque_arrived_on', '2026-12-08', 'cheque_amount_cents', 10000, 'cheque_reference', 'CHQ-1')) -> 'changed')::text), '["cheque arrived"]');
select test.eq('REQ-859: part paid: $100 paid, status unchanged', ((test.rq6i('tot')).status, (test.rq6i('tot')).paid_cents, (test.rq6b('tot')).insurer_claim_status)::text, '(part_paid,10000,cheque_mailed)');
select app.insurer_rental_update(test.id('rq6_fin'), jsonb_build_object('booking', test.rq6v('tot') ->> 'booking_number', 'cheque_arrived_on', '2026-12-09'));
select test.eq('REQ-859: the cheque for the rest marks the invoice paid and the status Paid; the rental is not closed',
  ((test.rq6i('tot')).status, (test.rq6i('tot')).balance_cents, (test.rq6b('tot')).insurer_claim_status, (test.rq6b('tot')).insurer_cheque_arrived_on::text, (test.rq6b('tot')).status <> 'closed')::text, '(paid,0,paid,2026-12-09,t)');
select app.insurer_rental_update(test.id('rq6_cs'), jsonb_build_object('booking', test.rq6v('past') ->> 'booking_number', 'claim_status', 'call_back', 'claim_status_note', 'Call Pat about the days'));
select test.eq('REQ-859: Call back needed is counted and the list can show only those',
  (select (l ->> 'call_back_count', jsonb_array_length(l -> 'rows'), l -> 'rows' -> 0 ->> 'claim_status')::text from app.insurer_rentals_json(test.id('rq6_cs'), '{"claim_status": "call_back"}') l), '(1,1,call_back)');
select test.throws('REQ-859: the list filter takes only the five statuses', $$select app.insurer_rentals_json(test.id('rq6_cs'), '{"claim_status": "bogus"}')$$, '%call_back, email_sent%');

-- ================================================================ REQ-607: no email and no phone on a regular rental
insert into test.rq6 select 'reg', app.door(test.id('rq6_admin'), 'aal2', 'ops_do', 'manual_rental_create', jsonb_build_object(
  'vehicle_id', test.rq6v('car') ->> 'vehicle_id', 'pickup_at', date_trunc('hour', now()) + interval '30 days', 'return_at', date_trunc('hour', now()) + interval '33 days',
  'coverage_option', 1, 'source', 'walk_in', 'sales_choice', 'for_carmacars', 'agreement', 'paper',
  'renter', jsonb_build_object('full_name', 'Nia Walkin', 'date_of_birth', '1980-01-01'),
  'payment', jsonb_build_object('mode', 'other_way', 'method', 'e_transfer', 'reference', 'RQ6-ET1'), 'deposit', jsonb_build_object('method', 'cash')));
select test.eq('REQ-607: a regular rental (the renter pays, on the calendar) saves with no email and no phone',
  (select (b.bill_to, b.blocks_calendar, r.email is null, r.mobile is null, r.user_id is null)::text from bookings b join renters r on r.id = b.renter_id where b.id = (test.rq6v('reg') ->> 'booking_id')::uuid),
  '(renter,t,t,t,t)');
select test.throws('REQ-607: a payment link still needs the email', $$select app.manual_rental_create(test.id('rq6_admin'), jsonb_build_object(
  'vehicle_id', test.rq6v('car') ->> 'vehicle_id', 'pickup_at', date_trunc('hour', now()) + interval '40 days', 'return_at', date_trunc('hour', now()) + interval '43 days',
  'coverage_option', 1, 'source', 'walk_in', 'sales_choice', 'for_carmacars', 'agreement', 'paper',
  'renter', jsonb_build_object('full_name', 'Lin Linkpay', 'date_of_birth', '1980-01-01'), 'payment', jsonb_build_object('mode', 'link'), 'deposit', jsonb_build_object('method', 'cash')))$$, '%email%');
insert into test.rq6 select 'ins_on', app.insurer_rental_create(test.id('rq6_cs'), test.rq6new(jsonb_build_object('claim_number', 'RQ6-ON', 'vehicle_id', test.rq6v('car') ->> 'vehicle_id', 'bypass', false,
  'pickup_at', date_trunc('hour', now()) + interval '50 days', 'return_at', date_trunc('hour', now()) + interval '53 days')));
select test.eq('REQ-607: an insurance rental on the calendar saves with no email and no phone',
  (select (b.blocks_calendar, r.email is null, r.mobile is null)::text from bookings b join renters r on r.id = b.renter_id where b.id = (test.rq6b('ins_on')).id), '(t,t,t)');

-- ================================================================ REQ-646: a closed insurer rental still gets its agreement, signed on the staff device
set session_replication_role = replica;
update bookings set status = 'closed', checked_in_at = return_at where id = (test.rq6b('past')).id;
set session_replication_role = origin;
select test.eq('REQ-646: Sign now on a closed insurer rental with no renter account: staff make the agreement after the trip',
  (select (x ->> 'ready', x ->> 'after_trip', x ->> 'as_staff')::text from public.server_sign_now_prepare((test.rq6b('past')).id, test.id('rq6_admin')) x), '(false,true,true)');
select test.eq('REQ-646: an Admin marks it to be made after the trip',
  app.door(test.id('rq6_admin'), 'aal2', 'ops_do', 'agreement_after_trip', jsonb_build_object('booking', (test.rq6b('past')).id)) ->> 'after_trip', 'true');
select test.eq('REQ-646: the invoice of the closed rental is still made from the booking', (app.insurer_from_booking((test.rq6b('past')).id) #>> '{lines,0,quantity}') is not null, true);

select test.ok('REQ-605: the functions are for the server only', not has_function_privilege('authenticated', 'app.insurer_rental_update_pre5560(uuid, jsonb)', 'execute') and not has_function_privilege('authenticated', 'app.insurer_rental_update_pre6360(uuid, jsonb)', 'execute') and not has_function_privilege('anon', 'app.pdf_facts_pre5560(text, text, uuid)', 'execute'));
