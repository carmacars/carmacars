-- 99: The partner's edits to Insurance replacements (migration 5560, REQ-600 to 605, REQ-607, REQ-646): View PDF prints the latest edit,
-- a past return keeps the rental open and saves on Add and Extend, a typed car needs no plate, a total instead of the rate,
-- the claim status in the list, a rental with no renter email or phone, and authorized vs entered (REQ-975, 6568). Fixtures start with "rq6".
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

-- ================================================================ REQ-975 (6568): authorized vs entered, the authorization history
insert into test.rq6 select 'auth', app.insurer_rental_create(test.id('rq6_cs'), test.rq6new(jsonb_build_object('claim_number', 'RQ6-AUTH',
  'car', jsonb_build_object('year', 2024, 'make', 'Mazda', 'model', '3'), 'daily_rate_cents', 6000, 'authorized_days', 10,
  'authorized_on', '2026-12-01', 'authorization_reference', 'AUTH-1')));
select test.eq('REQ-975: Add records the first authorization with its day and reference',
  (select (a.kind, a.daily_rate_cents, a.days, a.total_cents, a.authorized_on, a.reference)::text from insurer_authorizations a where a.booking_id = (test.rq6b('auth')).id),
  '(initial,6000,10,60000,2026-12-01,AUTH-1)');
select test.eq('REQ-975: entered from the booking equals authorized: no difference, not above',
  (select (c #>> '{entered,daily_rate_cents}', c #>> '{difference,total_cents}', c #>> '{difference,above_authorized}', c #>> '{authorized,unrecorded}')::text
     from app.insurer_rate_compare((test.rq6b('auth')).id) c), '(6000,0,false,false)');
select app.insurer_invoice_save(test.id('rq6_fin'), jsonb_build_object('booking', test.rq6v('auth') ->> 'booking_number',
  'lines', '[{"description": "Replacement rental, 10 day(s)", "quantity": 10, "rate_cents": 6500, "amount_cents": 65000}]'::jsonb));
select test.eq('REQ-975: a rate typed on the invoice above the authorization shows the gap and warns (rate, total)',
  (select (c #>> '{entered,daily_rate_cents}', c #>> '{entered,source}', c #>> '{difference,daily_rate_cents}', c #>> '{difference,total_cents}', c #>> '{difference,above_authorized}')::text
     from app.insurer_rate_compare((test.rq6b('auth')).id) c), '(6500,draft,500,5000,true)');
select app.insurer_rental_extend(test.id('rq6_cs'), jsonb_build_object('booking', test.rq6v('auth') ->> 'booking_number', 'return_at', (test.rq6b('auth')).return_at + interval '3 days',
  'reason', 'The insurer approved 3 more days', 'authorized_days', 13, 'daily_rate_cents', 6500, 'authorized_on', '2026-12-05', 'authorization_reference', 'AUTH-2'));
select test.eq('REQ-975: Extend adds a line (history kept) and the booking takes the new figures the agreement prints',
  (select (count(*), max(a.days) filter (where a.kind = 'extension'), max(a.reference) filter (where a.kind = 'extension'), (test.rq6b('auth')).insurer_authorized_days, (test.rq6b('auth')).insurer_authorized_daily_rate_cents)::text
     from insurer_authorizations a where a.booking_id = (test.rq6b('auth')).id), '(2,13,AUTH-2,13,6500)');
select test.eq('REQ-975: the extension line keeps the reason as its note', (select a.note from insurer_authorizations a where a.booking_id = (test.rq6b('auth')).id and a.kind = 'extension'), 'The insurer approved 3 more days');
select app.door(test.id('rq6_cs'), 'aal2', 'ops_do', 'insurer_rental_update', jsonb_build_object('booking', test.rq6v('auth') ->> 'booking_number', 'authorized_daily_rate_cents', 6200));
select test.eq('REQ-975: a lower rate on the claim adds a change line; the entered rate is now above it',
  (select (count(*) filter (where a.kind = 'change'), (c #>> '{difference,daily_rate_cents}'), (c #>> '{difference,above_authorized}'))::text
     from insurer_authorizations a, app.insurer_rate_compare((test.rq6b('auth')).id) c where a.booking_id = (test.rq6b('auth')).id group by c), '(1,300,true)');
select app.insurer_rental_update(test.id('rq6_cs'), jsonb_build_object('booking', test.rq6v('auth') ->> 'booking_number', 'adjuster_name', 'Pat Adjuster'));
select test.eq('REQ-975: a save that changes no authorized figure adds no line', (select count(*) from insurer_authorizations a where a.booking_id = (test.rq6b('auth')).id), 3::bigint);
select test.throws('REQ-975: the authorization day cannot be in the future', $$select app.insurer_rental_update(test.id('rq6_cs'), jsonb_build_object('booking', test.rq6v('auth') ->> 'booking_number',
  'record_authorization', true, 'authorized_on', (app.local_date(now()) + 2)::text))$$, '%cannot be in the future%');
select test.throws('REQ-975: an authorization line is never changed', $$update insurer_authorizations set days = 1 where booking_id = (test.rq6b('auth')).id$$, '%never changed%');
select test.eq('REQ-975: the rental page carries the comparison and the history', (select (jsonb_array_length(j #> '{rates,history}'), j #>> '{rates,authorized,reference}')::text
  from app.door(test.id('rq6_cs'), 'aal2', 'ops_read', 'insurer_rental', jsonb_build_object('booking', test.rq6v('auth') ->> 'booking_number')) j), '(3,)');
select test.eq('REQ-975: the report ties each row to its booking and lists the ones above authorized',
  (select (e ->> 'booking_number' = test.rq6v('auth') ->> 'booking_number', e ->> 'authorizations', e #>> '{difference,above_authorized}')::text
     from jsonb_array_elements(app.door(test.id('rq6_fin'), 'aal2', 'ops_read', 'insurer_rate_report', '{"above": true}') -> 'rows') e where e ->> 'claim_number' = 'RQ6-AUTH'), '(t,3,true)');
select test.throws('REQ-975: the report is for those who work insurance replacements', $$select app.insurer_rate_report(test.id('rq6_nobody'), '{}')$$, '%Admins, Finance and customer service%');
select test.ok('REQ-975: the new functions are for the server only', not has_function_privilege('authenticated', 'app.insurer_rate_report(uuid, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'app.insurer_auth_record(uuid, uuid, text, jsonb)', 'execute') and not has_function_privilege('anon', 'app.insurer_rate_compare(uuid)', 'execute'));

select test.ok('REQ-605: the functions are for the server only', not has_function_privilege('authenticated', 'app.insurer_rental_update_pre5560(uuid, jsonb)', 'execute') and not has_function_privilege('authenticated', 'app.insurer_rental_update_pre6360(uuid, jsonb)', 'execute') and not has_function_privilege('anon', 'app.pdf_facts_pre5560(text, text, uuid)', 'execute'));

-- ================================================================ REQ-1206 (7261): what the insurer authorized apart from the car driven
insert into test.rq6 select 'q7', app.insurer_rental_create(test.id('rq6_cs'), test.rq6new(jsonb_build_object('claim_number', 'RQ6-Q7',
  'car', jsonb_build_object('year', 2023, 'make', 'Audi', 'model', 'Q7'), 'daily_rate_cents', 8799,
  'pickup_at', date_trunc('hour', now()) + interval '70 days', 'return_at', date_trunc('hour', now()) + interval '80 days')));
select app.insurer_invoice_save(test.id('rq6_fin'), jsonb_build_object('booking', test.rq6v('q7') ->> 'booking_number', 'from_booking', true));
select app.door(test.id('rq6_cs'), 'aal2', 'ops_do', 'insurer_rental_update', jsonb_build_object('booking', test.rq6v('q7') ->> 'booking_number', 'vehicle_id', test.rq6v('car') ->> 'vehicle_id'));
select test.eq('REQ-1206: the rental moves to the fleet car driven; the typed-in car becomes the vehicle authorized; on the calendar and the owner''s revenue',
  (select (b.vehicle_id::text = test.rq6v('car') ->> 'vehicle_id', b.insurer_authorized_vehicle, b.blocks_calendar, app.booking_counts_for_owner(b), b.owner_id is not distinct from v.owner_id)::text
     from bookings b join vehicles v on v.id = b.vehicle_id where b.id = (test.rq6b('q7')).id), '(t,"2023 Audi Q7",t,t,t)');
select test.eq('REQ-1206: the invoice PDF names the vehicle authorized, not the car driven',
  app.pdf_facts('insurer_invoice', (test.rq6i('q7')).id::text) ->> 'vehicle', '2023 Audi Q7');
select test.eq('REQ-1206: the rental page has both', (select (j #>> '{booking,insurer_vehicle}', j #>> '{car,name}' <> '2023 Audi Q7')::text
  from app.door(test.id('rq6_cs'), 'aal2', 'ops_read', 'insurer_rental', jsonb_build_object('booking', test.rq6v('q7') ->> 'booking_number')) j), '("2023 Audi Q7",t)');
select app.insurer_rental_update(test.id('rq6_cs'), jsonb_build_object('booking', test.rq6v('q7') ->> 'booking_number', 'authorized_vehicle', '2023 Audi Q7 or similar', 'authorized_class', 'luxury'));
select test.eq('REQ-1206: a new vehicle authorized adds an authorization line that keeps it',
  (select (a.kind, a.vehicle, a.class_code)::text from insurer_authorizations a where a.booking_id = (test.rq6b('q7')).id order by a.seq desc limit 1), '(change,"2023 Audi Q7 or similar",luxury)');
select test.throws('REQ-1206: a class that does not exist is refused', $$select app.insurer_rental_update(test.id('rq6_cs'), jsonb_build_object('booking', test.rq6v('q7') ->> 'booking_number', 'authorized_class', 'spaceship'))$$, '%authorized_class: one of%');
insert into test.rq6 select 'clash', app.insurer_rental_create(test.id('rq6_cs'), test.rq6new(jsonb_build_object('claim_number', 'RQ6-CLASH',
  'car', jsonb_build_object('year', 2024, 'make', 'Kia', 'model', 'Soul'), 'pickup_at', date_trunc('hour', now()) + interval '49 days', 'return_at', date_trunc('hour', now()) + interval '54 days')));
select test.throws('REQ-1206: a car another rental holds on the calendar is refused (named)', $$select app.insurer_rental_update(test.id('rq6_cs'), jsonb_build_object('booking', test.rq6v('clash') ->> 'booking_number', 'vehicle_id', test.rq6v('car') ->> 'vehicle_id'))$$, '%taken on these dates%');
select test.ok('REQ-1206: the new functions are for the server only', not has_function_privilege('authenticated', 'app.insurer_car_driven_set(uuid, uuid, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'app.insurer_authorized_vehicle_set(uuid, jsonb)', 'execute') and not has_function_privilege('anon', 'app.insurer_vehicle_name(bookings)', 'execute'));

-- REQ-1279 (7397): the renter changed cars part way; each owner is credited for their own days, the insurer's side stays
select test.mk_owner('rq6_own1'); select test.mk_owner('rq6_own2'); select test.mk_owner('rq6_own3');
insert into test.rq6 select 'car' || n, jsonb_build_object('vehicle_id', test.mk_vehicle('RQ6V' || n, 'rq6_own' || n)) from generate_series(1, 3) n;
insert into test.rq6 select 'two', app.insurer_rental_create(test.id('rq6_cs'), test.rq6new(jsonb_build_object('claim_number', 'RQ6-TWO',
  'vehicle_id', test.rq6v('car1') ->> 'vehicle_id', 'authorized_vehicle', '2023 Audi Q7', 'daily_rate_cents', 8799,
  'pickup_at', date_trunc('hour', now()) - interval '12 days', 'return_at', date_trunc('hour', now()) + interval '8 days')));
select app.insurer_invoice_save(test.id('rq6_fin'), jsonb_build_object('booking', test.rq6v('two') ->> 'booking_number', 'from_booking', true));
-- the second car's earlier rental: it ended the day before the change, still confirmed because its pickup and return were never recorded
insert into test.rq6 select 'before', app.insurer_rental_create(test.id('rq6_cs'), test.rq6new(jsonb_build_object('claim_number', 'RQ6-BEFORE',
  'vehicle_id', test.rq6v('car2') ->> 'vehicle_id', 'pickup_at', date_trunc('hour', now()) - interval '7 days', 'return_at', date_trunc('hour', now()) - interval '6 days')));
set session_replication_role = replica; update bookings set status = 'confirmed' where id = (test.rq6b('before')).id; set session_replication_role = origin;
insert into test.rq6 select 'two_was', jsonb_build_object('lines', (test.rq6i('two')).lines, 'rate', (test.rq6b('two')).insurer_authorized_daily_rate_cents, 'charge', (test.rq6b('two')).rental_charge_cents);
create function test.rq6two(p jsonb) returns jsonb language sql as $$
  select app.door(test.id('rq6_cs'), 'aal2', 'ops_do', 'insurer_rental_update', jsonb_build_object('booking', test.rq6v('two') ->> 'booking_number', 'vehicle_id', test.rq6v('car2') ->> 'vehicle_id') || p) $$;
select test.throws('REQ-1279: not from before the pickup', $$select test.rq6two(jsonb_build_object('driven_from', now() - interval '13 days'))$$, '%between the pickup%');
select test.throws('REQ-1279: not ahead of time', $$select test.rq6two(jsonb_build_object('driven_from', now() + interval '1 day'))$$, '%once it happened%');
select test.throws('REQ-1279: not a day on which the other rental still had the car', $$select test.rq6two(jsonb_build_object('driven_from', date_trunc('hour', now()) - interval '6 days 12 hours'))$$, '%taken on these dates%');
set session_replication_role = replica; update bookings set status = 'on_rent' where id = (test.rq6b('before')).id; set session_replication_role = origin;
select test.throws('REQ-1279: not while another renter still has the car, even past its return', $$select test.rq6two(jsonb_build_object('driven_from', app.local_date((test.rq6b('two')).pickup_at) + 7))$$, '%taken on these dates%');
set session_replication_role = replica; update bookings set status = 'confirmed' where id = (test.rq6b('before')).id; set session_replication_role = origin;
select test.throws('REQ-1279: a day needs its car', $$select app.insurer_rental_update(test.id('rq6_cs'), jsonb_build_object('booking', test.rq6v('two') ->> 'booking_number', 'driven_from', '2026-01-01'))$$, '%goes with vehicle_id%');
select test.rq6two(jsonb_build_object('driven_from', app.local_date((test.rq6b('two')).pickup_at) + 7));
select test.eq('REQ-1279: 7 days to the first car, 13 to the second, on the booking and in the owners'' split', (select (j #>> '{cars_driven,0,days}', j #>> '{cars_driven,1,days}',
    (select string_agg(s.segment_days::text, ',' order by s.segment_starts_at) from booking_splits s where s.booking_id = (test.rq6b('two')).id),
    (select sum(s.rental_charge_cents) from booking_splits s where s.booking_id = (test.rq6b('two')).id) = (test.rq6v('two_was') ->> 'charge')::bigint)::text
  from app.insurer_rental_json(test.id('rq6_cs'), jsonb_build_object('booking', test.rq6v('two') ->> 'booking_number')) j), '(7,13,"7,13",t)');
select test.eq('REQ-1279: the vehicle authorized, the rate, the invoice and what its PDF names stay', ((test.rq6b('two')).insurer_authorized_vehicle, app.pdf_facts('insurer_invoice', (test.rq6i('two')).id::text) ->> 'vehicle',
  (test.rq6i('two')).lines = test.rq6v('two_was') -> 'lines', (test.rq6b('two')).insurer_authorized_daily_rate_cents = (test.rq6v('two_was') ->> 'rate')::bigint)::text, '("2023 Audi Q7","2023 Audi Q7",t,t)');
select test.eq('REQ-1279: the second car is out, the first is free', (select string_agg(v.status::text, ',' order by v.status::text) || ',' || bool_and((v.status = 'on_rent') = (v.id::text = test.rq6v('car2') ->> 'vehicle_id')) from vehicles v
  where v.id::text in (test.rq6v('car1') ->> 'vehicle_id', test.rq6v('car2') ->> 'vehicle_id')), 'available,on_rent,true');
select test.throws('REQ-1279: the car stays held from the change on', $$update bookings set return_at = return_at + interval '3 days', original_return_at = original_return_at + interval '3 days' where id = (test.rq6b('before')).id$$, '%not available for these dates%');
select app.insurer_rental_extend(test.id('rq6_cs'), jsonb_build_object('booking', test.rq6v('two') ->> 'booking_number', 'return_at', (test.rq6b('two')).return_at + interval '1 day'));
select test.eq('REQ-1279: an extension is not stopped by a rental that ended before the change, and its day is the second car''s',
  (select string_agg(s.days::text, ',' order by s.seq) from app.booking_segments((test.rq6b('two')).id) s), '7,14');
select test.eq('REQ-1279: nor is that ended rental held up by this one when its times are corrected', app.vehicle_is_available((test.rq6b('before')).vehicle_id,
  (test.rq6b('before')).pickup_at, (test.rq6b('before')).return_at + interval '1 hour', (test.rq6b('before')).id), true);
select test.throws('REQ-1279: a third car needs its day', $$select test.rq6two(jsonb_build_object('vehicle_id', test.rq6v('car3') ->> 'vehicle_id'))$$, '%give the day they got%');
select test.rq6two(jsonb_build_object('vehicle_id', test.rq6v('car1') ->> 'vehicle_id'));
select test.eq('REQ-1279: without a day it is one car since pickup again: the change is taken back', (select (b.vehicle_id::text = test.rq6v('car1') ->> 'vehicle_id', b.car_since is null,
    (select string_agg(s.segment_days::text, ',') from booking_splits s where s.booking_id = b.id), b.insurer_authorized_vehicle)::text from bookings b where b.id = (test.rq6b('two')).id), '(t,t,21,"2023 Audi Q7")');
-- a swap that really happened (Swap car, day 3), then a change recorded by mistake (day 9): only the mistake is taken back
select app.swap_vehicle((test.rq6b('two')).id, (test.rq6v('car3') ->> 'vehicle_id')::uuid, test.id('rq6_admin'), 'Flat tire', null, null, (test.rq6b('two')).pickup_at + interval '3 days');
select test.throws('REQ-1279: the current car saved again with no day never removes a real swap', $$select test.rq6two(jsonb_build_object('vehicle_id', test.rq6v('car3') ->> 'vehicle_id'))$$, '%already has%');
select test.throws('REQ-1279: nor does choosing the first car', $$select test.rq6two(jsonb_build_object('vehicle_id', test.rq6v('car1') ->> 'vehicle_id'))$$, '%give the day they got%');
select test.rq6two(jsonb_build_object('driven_from', app.local_date((test.rq6b('two')).pickup_at) + 9));
select app.build_owner_statement(v.owner_id, date_trunc('month', (test.rq6b('two')).return_at - interval '9 days')::date, null) from vehicles v where v.id::text = test.rq6v('car2') ->> 'vehicle_id';
create function test.rq6two_draft_lines() returns bigint language sql as $$ select count(*) from owner_statement_lines l join owner_statements st on st.id = l.owner_statement_id
  where l.booking_id = (test.rq6b('two')).id and l.vehicle_id::text = test.rq6v('car2') ->> 'vehicle_id' and st.status = 'draft' $$;
select test.ok('REQ-1279: the draft statement has the second car''s days', test.rq6two_draft_lines() > 0);
update owner_statements st set held_at = now() where st.status = 'draft' and exists (select 1 from owner_statement_lines l where l.owner_statement_id = st.id and l.booking_id = (test.rq6b('two')).id and l.vehicle_id::text = test.rq6v('car2') ->> 'vehicle_id');
select test.throws('REQ-1279: a held statement with these days stops the change', $$select test.rq6two(jsonb_build_object('vehicle_id', test.rq6v('car3') ->> 'vehicle_id'))$$, '%is held and shows this rental%');
update owner_statements st set held_at = null where st.status = 'draft' and exists (select 1 from owner_statement_lines l where l.owner_statement_id = st.id and l.booking_id = (test.rq6b('two')).id and l.vehicle_id::text = test.rq6v('car2') ->> 'vehicle_id');
select test.rq6two(jsonb_build_object('vehicle_id', test.rq6v('car3') ->> 'vehicle_id'));
select test.eq('REQ-1279: the mistake is taken back, the real swap and each owner''s days stay', (select ((select string_agg(s.segment_days::text, ',' order by s.segment_starts_at) from booking_splits s where s.booking_id = b.id),
    b.vehicle_id::text = test.rq6v('car3') ->> 'vehicle_id', b.car_since = b.pickup_at + interval '3 days', b.owner_id = (select v.owner_id from vehicles v where v.id::text = test.rq6v('car1') ->> 'vehicle_id'))::text
  from bookings b where b.id = (test.rq6b('two')).id), '("3,18",t,t,t)');
select test.eq('REQ-1279: no draft statement keeps days for the car taken back', test.rq6two_draft_lines(), 0::bigint);
insert into bookings (booking_number, vehicle_id, renter_id, owner_id, status, pickup_at, return_at, original_return_at, car_since, billable_days, rate_card_id, daily_rate_cents, weekend_rate_cents, weekly_rate_cents, monthly_rate_cents, rate_applied, rental_charge_cents, km_allowance_per_day, km_allowance_total, overage_cents_per_km, deposit_cents)
  select 'RQ6-SINCE', b.vehicle_id, b.renter_id, b.owner_id, 'requested', b.return_at + interval '30 days', b.return_at + interval '31 days', b.return_at + interval '31 days', b.return_at + interval '31 days', 1, b.rate_card_id, b.daily_rate_cents, b.weekend_rate_cents, b.weekly_rate_cents, b.monthly_rate_cents, b.rate_applied, b.daily_rate_cents, b.km_allowance_per_day, b.km_allowance_per_day, b.overage_cents_per_km, b.deposit_cents from bookings b where b.id = (test.rq6b('two')).id;
select test.ok('REQ-1279: a new booking never carries a car change', (select car_since is null from bookings where booking_number = 'RQ6-SINCE'));
delete from bookings where booking_number = 'RQ6-SINCE';
select test.ok('REQ-1279: the new functions are for the server only', not has_function_privilege('authenticated', 'app.insurer_car_changed_on(uuid, uuid, jsonb)', 'execute')
  and not has_function_privilege('anon', 'app.insurer_car_offer_clash(uuid, uuid, timestamptz)', 'execute'));

-- REQ-1206 (7303): fewer days covered moves the per-day fee lines with the rental line; a one-off line stays
insert into test.rq6 select 'pd', app.insurer_rental_create(test.id('rq6_cs'), test.rq6new(jsonb_build_object('claim_number', 'RQ6-PD',
  'car', jsonb_build_object('year', 2023, 'make', 'Audi', 'model', 'Q7'), 'daily_rate_cents', 8799,
  'pickup_at', date_trunc('hour', now()) + interval '90 days', 'return_at', date_trunc('hour', now()) + interval '100 days')));
select app.insurer_rental_update(test.id('rq6_cs'), jsonb_build_object('booking', test.rq6v('pd') ->> 'booking_number', 'authorized_days', 4));
select test.eq('REQ-1206: covered days 4: the rental and VLF lines take 4 days, the delivery line stays one',
  (select string_agg((e ->> 'quantity') || 'x' || (e ->> 'rate_cents') || '=' || (e ->> 'amount_cents'), ' ' order by n)
     from jsonb_array_elements(app.insurer_refresh_days((test.rq6b('pd')).id, jsonb_build_object('lines', jsonb_build_array(
       jsonb_build_object('description', 'Replacement rental', 'quantity', 10, 'rate_cents', 8799, 'amount_cents', 87990),
       jsonb_build_object('description', 'VLF (vehicle licence fee)', 'quantity', 10, 'rate_cents', 250, 'amount_cents', 2500),
       jsonb_build_object('description', 'Delivery', 'quantity', 1, 'rate_cents', 5000, 'amount_cents', 5000)))) -> 'lines') with ordinality x(e, n)),
  '4x8799=35196 4x250=1000 1x5000=5000');

-- ================================================================ REQ-1207 (7262): invoice lines, claim fields, budget, past authorizations
select test.eq('REQ-1207: a line from the booking says what it is; the days and the rate are its fields',
  (select (l ->> 'description', l ->> 'quantity', l ->> 'rate_cents')::text from app.insurer_line_plain('{"description": "VLF (vehicle licence fee): 30 days at $4.00 a day", "amount_cents": 7500}') l), '("VLF (vehicle licence fee)",30,250)');
select test.eq('REQ-1207: the rental line has no days in its words', app.insurer_from_booking((test.rq6b('q7')).id) #>> '{lines,0,description}', 'Replacement rental');
select app.door(test.id('rq6_cs'), 'aal2', 'ops_do', 'insurer_rental_update', jsonb_build_object('booking', test.rq6v('q7') ->> 'booking_number',
  'at_fault', 'no', 'claim_outcome', 'write_off', 'rental_budget_cents', 300000, 'insurer_phone', '905-555-0100 ext. 12'));
select test.eq('REQ-1207: at fault, write-off, budget and the insurer''s phone are saved (the phone on the insurer)',
  ((test.rq6b('q7')).insurer_at_fault, (test.rq6b('q7')).insurer_claim_outcome, (test.rq6b('q7')).insurer_rental_budget_cents, (select claims_phone from insurers where id = (test.rq6b('q7')).insurer_id))::text,
  '(no,write_off,300000,"905-555-0100 ext. 12")');
select test.eq('REQ-1207: the rental page shows them, the budget left, the fees to add and the adjusters',
  (select (j #>> '{claim,at_fault}', j #>> '{rates,budget,budget_cents}', jsonb_array_length(j -> 'fee_options') > 10, jsonb_typeof(j -> 'adjusters'), jsonb_typeof(j -> 'adjuster_emails'))::text
     from app.door(test.id('rq6_fin'), 'aal2', 'ops_read', 'insurer_rental', jsonb_build_object('booking', test.rq6v('q7') ->> 'booking_number')) j), '(no,300000,t,array,array)');
select test.throws('REQ-1207: at fault is yes, no or unknown', $$select app.insurer_rental_update(test.id('rq6_cs'), jsonb_build_object('booking', test.rq6v('q7') ->> 'booking_number', 'at_fault', 'maybe'))$$, '%yes, no or unknown%');
select test.ok('REQ-1207: the insurer page lists past authorizations by class and vehicle',
  (select bool_or(e ->> 'vehicle' = '2023 Audi Q7 or similar' and e ->> 'class_code' = 'luxury') from jsonb_array_elements(app.insurer_billing(test.id('rq6_admin'), jsonb_build_object('insurer', test.rq6v('ins') #>> '{}')) -> 'authorizations') e));
select test.ok('REQ-1207: the new functions are for the server only', not has_function_privilege('authenticated', 'app.insurer_claim_extra_set(uuid, uuid, jsonb)', 'execute')
  and not has_function_privilege('anon', 'app.insurer_fee_options()', 'execute') and not has_function_privilege('authenticated', 'app.insurer_adjusters_of(uuid)', 'execute'));

-- ================================================================ REQ-1171 (7264): the renter asks for an insurance replacement
create function test.rq6req(p_ins jsonb) returns jsonb language sql security definer as $$
  select app.submit_booking_request(jsonb_build_object('vehicle_id', (select v.id from vehicles v join public_vehicle_listings l on l.vehicle_id = v.id where v.status = 'available' and not v.outside_fleet and not coalesce(v.is_sample, false)
      and app.vehicle_is_available(v.id, date_trunc('hour', now()) + interval '140 days', date_trunc('hour', now()) + interval '143 days', null) order by v.created_at limit 1),
    'pickup_at', date_trunc('hour', now()) + interval '140 days', 'return_at', date_trunc('hour', now()) + interval '143 days',
    'booking_type', 'standard', 'request_key', gen_random_uuid(),
    'details', jsonb_build_object('source', 'web', 'insurance_replacement', p_ins),
    'renter', jsonb_build_object('full_name', 'Ira Insured', 'email', 'ira.insured@example.test', 'mobile', '(289) 555-0871', 'date_of_birth', '1988-04-05', 'licence_class', 'G', 'licence_issuer', 'ON'),
    'consents', jsonb_build_object('terms', jsonb_build_object('accepted', true, 'version', 'v', 'text', 't'), 'privacy', jsonb_build_object('accepted', true, 'version', 'v', 'text', 't'))))
$$;
insert into test.rq6 select 'req', test.rq6req(jsonb_build_object('insurer', ' RQ6 Mutual ', 'claim_number', 'RQ6-REQ', 'adjuster_email', 'Adj@Example.TEST', 'at_fault', 'no', 'drivable', 'no', 'extra', 'dropped'));
select test.eq('REQ-1171: the request is in without a coverage choice from the renter, the claim fields cleaned, still a website request',
  (select (b.request_details -> 'insurance_replacement', b.coverage_option, b.request_details ->> 'source')::text from bookings b where b.id = (test.rq6v('req') ->> 'booking_id')::uuid),
  ('{"insurer": "RQ6 Mutual", "at_fault": "no", "drivable": "no", "claim_number": "RQ6-REQ", "adjuster_email": "adj@example.test"}', 1, 'web')::text);
select test.ok('REQ-1171, REQ-1458: an Admin gets one To do to call the insurer',
  (select count(*) = 1 and bool_and(t.queue = 'admin') from tasks t where t.booking_id = (test.rq6v('req') ->> 'booking_id')::uuid and t.task_type = 'insurer_replacement_request'));
select test.eq('REQ-1171: the request email shows no estimate',
  (select (x ->> 'insurance_replacement', x ->> 'estimate_amount')::text from app.notification_payload('renter_request_received', jsonb_populate_record(null::app_events, jsonb_build_object('id', 1, 'code', 'renter_request_received', 'entity', 'booking', 'entity_id', test.rq6v('req') ->> 'booking_id', 'payload', '{}'::jsonb)), '{}'::jsonb) x),
  ('true', null)::text);
select test.eq('REQ-1171: Switch to insurance replacement starts from what the renter typed',
  (select (x ->> 'claim_number', x ->> 'adjuster_email', x ->> 'at_fault', x ->> 'insurer_typed')::text from app.insurer_switch_source(test.id('rq6_cs'), jsonb_build_object('booking', test.rq6v('req') ->> 'booking_number')) x),
  ('RQ6-REQ', 'adj@example.test', 'no', 'RQ6 Mutual')::text);
select test.ok('REQ-1171: the helpers are not open to visitors', not has_function_privilege('anon', 'app.booking_is_insurer_request(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'app.insurer_request_clean(jsonb)', 'execute'));

-- ================================================================ REQ-1264 to 1267 (7362): insurance companies are contacts, with their claims, profile and rates
select test.mk_user('rq6_fleet', 'va', 'fleet');
create function test.rq6ins() returns uuid language sql stable as $$ select (test.rq6v('ins') #>> '{}')::uuid $$;
update insurers set claims_phone = '(905) 555-0188', billing_phone = '+19055550189' where id = test.rq6ins();
insert into insurer_adjusters (insurer_id, name, email, phone) values (test.rq6ins(), 'Jane Rq6', 'jane.rq6@example.test', '(416) 555-0377 ext. 22');
select test.eq('REQ-1264: an adjuster''s phone (extension dropped) finds the adjuster and the company', app.insurer_for_number('+14165550377') ->> 'label', 'Jane Rq6 (Rq6 Example Mutual)');
select test.eq('REQ-1264: the company''s claims line finds the company', app.insurer_for_number('(905) 555-0188') ->> 'label', 'Rq6 Example Mutual');
select test.ok('REQ-1264: a number of nobody finds nothing', app.insurer_for_number('+14165550100') is null);
-- 7406: two people on one line, then a second company on the same line
select test.eq('REQ-1264: an extension after + is dropped, a + country code is not', array[app.insurer_phone_e164('9055550166 +240252'), app.insurer_phone_e164('+19055550166')]::text, '{+19055550166,+19055550166}');
insert into insurer_adjusters (insurer_id, name, phone) values (test.rq6ins(), 'Ann Rq6', '905-555-0166 x1'), (test.rq6ins(), 'Bob Rq6', '9055550166 +2');
insert into insurers (name, claims_phone) values ('Rq6 Sister', '905-555-0166');
select test.eq('REQ-1264: a line several people share is the companies'', in the call log and in Quo', array[app.insurer_for_number('+19055550166') ->> 'label', app.insurer_for_number('+19055550166') ->> 'adjuster_id',
  (select string_agg(distinct q.name, '|') from app.quo_people_v q where q.n = '+19055550166')]::text, '{"Rq6 Example Mutual / Rq6 Sister",NULL,"Rq6 Example Mutual / Rq6 Sister"}');
select test.eq('REQ-1265: a call from the sister company lists the claims of the company on the same line',
  jsonb_array_length(app.insurer_call_card(test.id('rq6_cs'), (select id from insurers where name = 'Rq6 Sister'), null) -> 'claims'), jsonb_array_length(app.insurer_active_claims(test.id('rq6_cs'), test.rq6ins(), null)));
delete from insurer_adjusters where insurer_id = test.rq6ins() and name in ('Ann Rq6', 'Bob Rq6');
delete from insurers where name = 'Rq6 Sister';
select test.ok('REQ-1264: Quo is given the company (claims and billing line) and the adjuster with the company',
  exists (select 1 from app.quo_people_v q where q.n = '+19055550188' and q.kind = 'insurer' and q.name = 'Rq6 Example Mutual' and q.company = 'Rq6 Example Mutual')
  and exists (select 1 from app.quo_people_v q where q.n = '+19055550189' and q.kind = 'insurer')
  and exists (select 1 from app.quo_people_v q where q.n = '+14165550377' and q.kind = 'insurer_adjuster' and q.name = 'Jane Rq6 (Rq6 Example Mutual)' and q.company = 'Rq6 Example Mutual'));
select test.ok('REQ-1264: the three numbers are marked for the Quo sync', (select count(*) = 3 from quo_contacts where number in ('+19055550188', '+19055550189', '+14165550377') and dirty_at is not null));
select test.ok('REQ-1264: a call from the adjuster is a thread of the adjuster, named as the company shows it',
  (select t.insurer_id = test.rq6ins() and t.adjuster_id is not null and t.name = 'Jane Rq6 (Rq6 Example Mutual)' from app.phone_thread_for('+14165550377') t));
insert into phone_activity (thread_id, kind, direction, started_at) select id, 'call', 'in', now() from phone_threads where number = '+14165550377';
select test.eq('REQ-1266: the call is on the insurer''s profile at once', (select body from insurer_contact_log where insurer_id = test.rq6ins() and kind = 'call'), 'Call from them, on now');
update phone_activity set answered_at = now(), ended_at = now(), duration_seconds = 125 where thread_id = (select id from phone_threads where number = '+14165550377');
select test.eq('REQ-1266: the same entry gets the length of the call when it ends', (select (count(*), max(body))::text from insurer_contact_log where insurer_id = test.rq6ins() and kind = 'call'), '(1,"Call from them, 2 min 05 s")');
select test.ok('REQ-1266: the insurer and the adjuster have a last contact', (select i.last_contact_at is not null and a.last_contact_at is not null from insurers i, insurer_adjusters a where i.id = test.rq6ins() and a.insurer_id = i.id and a.email = 'jane.rq6@example.test'));
insert into inbound_emails (message_id, from_address, subject, body) values ('rq6-insurer-mail-1', 'Jane.Rq6@Example.Test', 'Claim RQ6-1 update', 'The rate is approved.');
select test.ok('REQ-1235: an email from the adjuster is tied to the insurer and the adjuster, and logged on the profile',
  (select e.insurer_id = test.rq6ins() and e.adjuster_id is not null from inbound_emails e where e.message_id = 'rq6-insurer-mail-1')
  and exists (select 1 from insurer_contact_log l where l.insurer_id = test.rq6ins() and l.kind = 'email' and l.body = 'Email from them: Claim RQ6-1 update'));
select test.ok('REQ-1266: an authorization recorded on a rental is on the profile with no one typing it',
  exists (select 1 from insurer_contact_log l where l.insurer_id = test.rq6ins() and l.kind = 'authorization' and l.auto and l.body like 'Authorized $%a day on CC-%'));
select test.ok('REQ-1267: the rates authorized before are kept by class, for the company and for the adjuster',
  jsonb_array_length(app.insurer_rate_history(test.rq6ins(), null)) >= 1
  and (select (e ->> 'last_rate_cents')::bigint > 0 from jsonb_array_elements(app.insurer_rate_history(test.rq6ins(), null)) e limit 1));
update bookings set insurer_adjuster_id = (select id from insurer_adjusters where email = 'jane.rq6@example.test') where id = (test.rq6b('past')).id;
select test.ok('REQ-1267: the adjuster''s own rental shows in the adjuster''s rates', jsonb_array_length(app.insurer_rate_history(test.rq6ins(), (select id from insurer_adjusters where email = 'jane.rq6@example.test'))) >= 1);
select test.ok('REQ-1265: the card lists the active claims with the adjuster''s own first, and each one''s authorized rate',
  (select (c -> 'claims' -> 0 ->> 'mine')::boolean and jsonb_array_length(c -> 'claims') >= 2 and (c -> 'claims' -> 0 ->> 'authorized_daily_rate_cents')::bigint = 5000
          and c #>> '{adjuster,name}' = 'Jane Rq6' and c #>> '{insurer,name}' = 'Rq6 Example Mutual'
     from (select app.insurer_call_card(test.id('rq6_admin'), test.rq6ins(), (select id from insurer_adjusters where email = 'jane.rq6@example.test')) as c) x));
select test.ok('REQ-1265: the pop-up lists the call as an insurance call with its card, for an Admin and for customer service',
  (select bool_and(e ->> 'kind' = 'insurer' and e ->> 'who' = 'Jane Rq6 (Rq6 Example Mutual)' and jsonb_array_length(e #> '{insurer,claims}') >= 2)
     from jsonb_array_elements(app.caller_live(test.id('rq6_admin'), '{}'::jsonb) -> 'calls') e where e ->> 'number' = '+14165550377'));
update phone_activity set sent_by = test.id('rq6_cs') where thread_id = (select id from phone_threads where number = '+14165550377');
select test.ok('REQ-1265: customer service sees it too, when the call is theirs (own calls only, REQ-933)', (select count(*) >= 1 from jsonb_array_elements(app.caller_live(test.id('rq6_cs'), '{}'::jsonb) -> 'calls') e where e ->> 'kind' = 'insurer'));
select test.ok('REQ-1265: Fleet, who does not work insurance replacements, gets no insurer card', (select count(*) = 0 from jsonb_array_elements(app.caller_live(test.id('rq6_fleet'), '{}'::jsonb) -> 'calls') e where e ->> 'kind' = 'insurer'));
-- notes from the call
select app.door(test.id('rq6_cs'), 'aal2', 'va_do', 'insurer_note_add', jsonb_build_object('body', 'Adjuster will confirm the extension tomorrow', 'booking_number', (test.rq6b('past')).booking_number));
select test.ok('REQ-1265: a note typed on a claim is on the rental''s notes and on the insurer''s profile',
  exists (select 1 from insurer_rental_notes n where n.booking_id = (test.rq6b('past')).id and n.body = 'Adjuster will confirm the extension tomorrow')
  and exists (select 1 from insurer_contact_log l where l.insurer_id = test.rq6ins() and l.kind = 'note' and not l.auto and l.body = (test.rq6b('past')).booking_number || ': Adjuster will confirm the extension tomorrow'));
select app.door(test.id('rq6_cs'), 'aal2', 'va_do', 'insurer_note_add', jsonb_build_object('body', 'Prefers email after 4 pm', 'adjuster_id', (select id from insurer_adjusters where email = 'jane.rq6@example.test')));
select test.ok('REQ-1265: a note on the adjuster is on the insurer''s profile, with the adjuster',
  exists (select 1 from insurer_contact_log l where l.insurer_id = test.rq6ins() and l.kind = 'note' and l.body = 'Prefers email after 4 pm' and l.adjuster_id is not null and l.created_by = test.id('rq6_cs')));
select test.throws('REQ-1265: a note needs words', $$select app.insurer_note_add(test.id('rq6_cs'), '{"body": " ", "insurer_id": "00000000-0000-0000-0000-000000000000"}'::jsonb)$$, '%Write the note%');
select test.throws('REQ-1265: Fleet cannot write insurer notes', $$select app.insurer_note_add(test.id('rq6_fleet'), jsonb_build_object('body', 'x', 'insurer_id', test.rq6ins()))$$, '%Insurance replacements are for%');
select test.ok('REQ-1266: the insurer page reads the profile timeline and each adjuster''s rates',
  (select jsonb_array_length(x -> 'contact_log') >= 4 and jsonb_array_length(x -> 'adjuster_rates') >= 1 and x -> 'last_contact_at' is not null
     from (select app.insurer_billing(test.id('rq6_admin'), jsonb_build_object('insurer', test.rq6ins())) as x) y));
select test.ok('REQ-1264: the new functions are for the server only',
  not has_function_privilege('authenticated', 'app.insurer_call_card(uuid, uuid, uuid)', 'execute') and not has_function_privilege('anon', 'app.insurer_for_number(text)', 'execute')
  and not has_function_privilege('authenticated', 'app.insurer_note_add(uuid, jsonb)', 'execute') and not has_function_privilege('authenticated', 'app.insurer_log_contact(uuid, uuid, uuid, text, text, uuid, boolean, uuid, timestamptz)', 'execute'));
select test.ok('REQ-1266: the profile table is Admin-only behind row-level security', (select relrowsecurity from pg_class where oid = 'public.insurer_contact_log'::regclass));

-- ================================================================ REQ-1241 and REQ-1235 (7363)
select test.ok('REQ-1241: the rental read carries no typed number until one is typed', (app.insurer_rental_json(test.id('rq6_admin'), jsonb_build_object('booking', test.rq6v('q7') ->> 'booking_number')) -> 'booking_invoice_number') = 'null'::jsonb);
select app.door(test.id('rq6_fin'), 'aal2', 'ops_do', 'insurer_invoice_number_sync', jsonb_build_object('booking', test.rq6v('q7') ->> 'booking_number', 'invoice_number', ' CA-2026-0042 '));
select test.eq('REQ-1241: Match invoice numbers sets the invoice number to the one typed on the booking, and keeps it on the booking',
  (select (i.invoice_number, b.insurer_invoice_number)::text from bookings b join insurer_invoices i on i.booking_id = b.id where b.id = (test.rq6b('q7')).id), '(CA-2026-0042,CA-2026-0042)');
select test.eq('REQ-1241: the rental page reads the number typed on the booking', app.insurer_rental_json(test.id('rq6_admin'), jsonb_build_object('booking', test.rq6v('q7') ->> 'booking_number')) ->> 'booking_invoice_number', 'CA-2026-0042');
select test.ok('REQ-1241: the change is in the rental''s history', exists (select 1 from booking_events e where e.booking_id = (test.rq6b('q7')).id and e.kind = 'insurer_claim' and e.note like 'Invoice number changed from INS-% to CA-2026-0042 to match the booking'));
select test.ok('REQ-1241: pressing it again changes nothing', (app.insurer_invoice_number_sync(test.id('rq6_fin'), jsonb_build_object('booking', test.rq6v('q7') ->> 'booking_number')) ->> 'changed') = 'false');
select test.throws('REQ-1241: another invoice''s number is refused', $$select app.insurer_invoice_number_sync(test.id('rq6_fin'), jsonb_build_object('booking', test.rq6v('tot') ->> 'booking_number', 'invoice_number', 'CA-2026-0042'))$$, '%already on the invoice of%');
select test.throws('REQ-1241: Sales and Fleet do not change invoice numbers', $$select app.insurer_invoice_number_sync(test.id('rq6_fleet'), jsonb_build_object('booking', test.rq6v('q7') ->> 'booking_number', 'invoice_number', 'X-1'))$$, '%Insurer invoices are for%');
-- REQ-1235: the insurer's email and unmatched call come with the company's active rentals
insert into inbound_emails (message_id, from_address, subject, body) values ('rq6-insurer-mail-2', 'jane.rq6@example.test', 'Please extend RQ6-1', 'Extension approved.');
select test.ok('REQ-1235: the Unmatched list shows the adjuster''s email with the company''s active rentals, the adjuster''s own first',
  (select (e #>> '{insurer,name}') = 'Rq6 Example Mutual' and (e #>> '{insurer,adjuster}') = 'Jane Rq6' and jsonb_array_length(e #> '{insurer,rentals}') >= 2
     from jsonb_array_elements(app.comms_unmatched(test.id('rq6_admin'), '{}'::jsonb) -> 'emails') e where e ->> 'subject' = 'Please extend RQ6-1'));
select test.ok('REQ-1235: the Unmatched list still reads a conversation by id', app.comms_unmatched(test.id('rq6_admin'), jsonb_build_object('id', (select id from phone_threads where number = '+14165550377'))) ? 'items');

-- 7424: someone at the insurer whose address is not saved, a paid invoice's rate, and the card after the call
select test.eq('REQ-1235: the company domain of an address, never a personal mailbox', array[app.email_company_domain('a@cc.intact.net'), app.email_company_domain('B@Claims.Gov.on.ca'), app.email_company_domain('x@gmail.com'), app.email_company_domain(null)]::text, '{intact.net,gov.on.ca,NULL,NULL}');
insert into insurers (name, billing_email) values ('Rq6 Group Sister', 'billing@rq6group.test');
update insurers set claims_email = 'claims@mail.rq6group.test' where id = test.rq6ins();
insert into inbound_emails (message_id, from_address, from_name, subject, body, automated, booking_id) values
  ('rq6-dom-1', 'jrq6@rq6group.test', 'Rq6, Jane', 'Domain one', 'x', false, null),
  ('rq6-dom-2', 'desk@rq6group.test', 'Cheque Desk', 'Domain two', 'x', false, null),
  ('rq6-dom-3', 'no-reply@rq6group.test', 'Rq6 Group', 'Domain three', 'x', true, null),
  ('rq6-dom-4', 'someone@rq6other.test', 'Jane Rq6', 'Domain four', 'x', false, null);
select test.eq('REQ-1235: an unsaved address is the insurer by its domain (the latest rental''s company of a group), the adjuster only by name; an automated or other sender is nobody''s',
  (select string_agg(right(e.message_id, 1) || ':' || coalesce(case when e.insurer_id = test.rq6ins() then 'ins' else 'other' end, '') || ':' || coalesce((select a.name from insurer_adjusters a where a.id = e.adjuster_id), '-'), ' ' order by e.message_id)
     from inbound_emails e where e.message_id like 'rq6-dom-_' and e.insurer_id is not null), '1:ins:Jane Rq6 2:ins:-');
select test.eq('REQ-1266: those emails are on the profile', (select count(*) from insurer_contact_log l where l.insurer_id = test.rq6ins() and l.kind = 'email' and l.body in ('Email from them: Domain one', 'Email from them: Domain two')), 2::bigint);
select test.ok('REQ-1235: the sender''s address is not saved on the adjuster', not exists (select 1 from insurer_adjusters where email in ('jrq6@rq6group.test', 'desk@rq6group.test')));
update inbound_emails set booking_id = (test.rq6b('past')).id, match_how = 'claim_number' where message_id in ('rq6-dom-2', 'rq6-dom-3');
select test.eq('REQ-1235: tied to a rental later: the automated one is the rental''s insurer''s too, each entry once and with the booking',
  (select (count(*), count(distinct l.source_id), bool_and(l.booking_id = (test.rq6b('past')).id))::text from insurer_contact_log l join inbound_emails e on e.id = l.source_id where e.message_id in ('rq6-dom-2', 'rq6-dom-3') and l.insurer_id = test.rq6ins()), '(2,2,t)');
insert into insurers (name) values ('Rq6named Mutual');
insert into inbound_emails (message_id, from_address, subject, body, booking_id) values
  ('rq6-dom-5', 'billing@rq6group.test', 'Domain five', 'x', (select b.id from bookings b where b.insurer_id is null order by b.created_at limit 1)),
  ('rq6-dom-6', 'kp@rq6namedinsurance.test', 'Domain six', 'x', null), ('rq6-dom-7', 'kp@rq6namedtires.test', 'Domain seven', 'x', null);
select test.eq('REQ-1235: an exact address is never moved to a sister company; a domain counts as the company''s name only when it is the name',
  (select string_agg(right(e.message_id, 1) || ':' || coalesce(i.name, '-'), ' ' order by e.message_id) from inbound_emails e left join insurers i on i.id = e.insurer_id where e.message_id in ('rq6-dom-5', 'rq6-dom-6', 'rq6-dom-7')),
  '5:Rq6 Group Sister 6:Rq6named Mutual 7:-');
delete from insurers where name = 'Rq6named Mutual';
delete from insurers where name = 'Rq6 Group Sister';
select set_config('test.rq6_paid', (select i.booking_id::text from insurer_invoices i join bookings b on b.id = i.booking_id where i.insurer_id = test.rq6ins() and i.status = 'paid' limit 1), false);
select test.ok('REQ-1267: (setup) this file has a paid insurer invoice', nullif(current_setting('test.rq6_paid', true), '') is not null);
begin;
delete from insurer_authorizations where booking_id = current_setting('test.rq6_paid')::uuid;
update bookings set insurer_authorized_class = 'exotic', insurer_authorized_days = 10 where id = current_setting('test.rq6_paid')::uuid;
update insurer_invoices set lines = '[{"description": "Rental charge, booking X, 10 day(s) authorized", "amount_cents": 61000}, {"description": "Delivery", "amount_cents": 5000}]' where booking_id = current_setting('test.rq6_paid')::uuid;
select (e ->> 'lines', e ->> 'last_rate_cents')::text as rq6_paid_rate from jsonb_array_elements(app.insurer_rate_history(test.rq6ins(), null)) e where e ->> 'class_code' = 'exotic' \gset
rollback;
select test.eq('REQ-1267: a paid invoice of a rental with no authorized rate counts, at its rental line over its days', :'rq6_paid_rate', '(1,6100)');
update phone_activity set started_at = now() - interval '50 minutes', ended_at = now() - interval '10 minutes' where thread_id = (select id from phone_threads where number = '+14165550377');
insert into phone_activity (thread_id, kind, direction, started_at) select t.id, 'call', 'in', now() - g * interval '1 minute' from app.phone_thread_for('+14165550399') t, generate_series(1, 4) g;
select test.eq('REQ-1265: other calls stay at the three newest', (select count(*) from jsonb_array_elements(app.caller_live(test.id('rq6_admin'), '{}'::jsonb) -> 'calls') e where e ->> 'kind' <> 'insurer'), 3::bigint);
select test.ok('REQ-1265: the card is still there 10 minutes after a 40 minute call', exists (select 1 from jsonb_array_elements(app.caller_live(test.id('rq6_admin'), '{}'::jsonb) -> 'calls') e where e ->> 'number' = '+14165550377' and e ->> 'kind' = 'insurer'));
update phone_activity set ended_at = now() - interval '16 minutes' where thread_id = (select id from phone_threads where number = '+14165550377');
select test.ok('REQ-1265: it closes 15 minutes after the call', not exists (select 1 from jsonb_array_elements(app.caller_live(test.id('rq6_admin'), '{}'::jsonb) -> 'calls') e where e ->> 'number' = '+14165550377'));

-- ================================================================ REQ-1259 (7348): every cheque of a sourced partner's insurer credits the sourcer by itself
select test.mk_user('rq6_seller', 'va', 'sales');
update staff_profiles set onboarding_exempt = true where user_id = test.id('rq6_seller');
insert into referral_partners (id, kind, business_name, referral_code, rate_kind, rate_bps, insurer_id, sourced_by, sourced_by_bps, commission_hst)
select test.id('partner:rq6'), 'body_shop', 'Rq6 Example Garage', 'RQ6GARAGE', 'percent', 6000, (test.rq6v('ins') #>> '{}')::uuid, test.id('rq6_seller'), 1000, false;
insert into test.rq6 select 'chq', app.insurer_rental_create(test.id('rq6_cs'), test.rq6new(jsonb_build_object('claim_number', 'RQ6-CHQ', 'referral_partner', '',
  'pickup_at', date_trunc('hour', now()) - interval '20 days', 'return_at', date_trunc('hour', now()) - interval '6 days',
  'car', jsonb_build_object('year', 2025, 'make', 'Toyota', 'model', 'Camry'), 'daily_rate_cents', 5000)));
create function test.rq6c() returns staff_commissions language sql stable security definer as $$ select * from staff_commissions where booking_id = (test.rq6b('chq')).id and kind = 'partner_sourced' order by created_at desc limit 1 $$;
select test.eq('REQ-1259: a rental billed to that insurer is the partner''s, although nobody picked them', (test.rq6b('chq')).referral_partner_id, test.id('partner:rq6'));
select app.insurer_invoice_save(test.id('rq6_fin'), jsonb_build_object('booking', test.rq6v('chq') ->> 'booking_number', 'lines', '[{"description": "Replacement rental", "quantity": 14, "rate_cents": 5000}, {"description": "Delivery", "quantity": 1, "rate_cents": 8000}]'::jsonb));
select app.insurer_invoice_send(test.id('rq6_fin'), jsonb_build_object('booking', test.rq6v('chq') ->> 'booking_number', 'email', false));
-- the car is back (its return report is another suite's subject)
set session_replication_role = replica;
update bookings set status = 'returned', checked_in_at = return_at where id = (test.rq6b('chq')).id;
set session_replication_role = default;
select app.referral_partner_sync((test.rq6b('chq')).id);
select test.eq('REQ-1259: before the cheque the share waits, already on the invoice subtotal ($780.00)', ((test.rq6c()).status, (test.rq6c()).base_cents, (test.rq6c()).amount_cents)::text, '(accruing,78000,7800)');
select app.insurer_rental_update(test.id('rq6_fin'), jsonb_build_object('booking', test.rq6v('chq') ->> 'booking_number', 'cheque_arrived_on', app.today()));
select test.eq('REQ-1259: the cheque in full: 10% of the subtotal before HST, approved with no button', ((test.rq6c()).status, (test.rq6c()).staff_id = test.id('rq6_seller'), (test.rq6c()).amount_cents)::text, '(approved,t,7800)');

-- ================================================================ REQ-1324, REQ-1326 to 1328 (7521, 7522): insurance calls
update app_events set processed_at = now() where processed_at is null;
select test.mk_user('rq6d_fleet', 'va', 'fleet');
create function test.rq6x(p_user text, p_call text, p_name text, p jsonb) returns jsonb language sql as $$ select app.door(test.id(p_user), 'aal2', p_call, p_name, p) $$;
create temp table rq6_ps2 as select id, phone_enabled e from program_settings;
update program_settings set phone_enabled = true where id is not null;
insert into insurers (name, claims_phone) values ('Rq6 Desk Mutual', '1-905-555-0166');

select test.ok('REQ-1324: the desk lists every active company, those with open claims first, with the number to call',
  (select d -> 'insurers' -> 0 ->> 'open_claims' <> '0' and d -> 'insurers' @> '[{"name": "Rq6 Desk Mutual", "phone": "+19055550166", "open_claims": 0}]' from test.rq6x('rq6_cs', 'va_read', 'insurer_desk', '{}') d));
select test.eq('REQ-1324: the claims card opens with no call behind it',
  test.rq6x('rq6_cs', 'va_read', 'insurer_card', jsonb_build_object('insurer_id', (select id from insurers where name = 'Rq6 Desk Mutual'))) #>> '{insurer,name}', 'Rq6 Desk Mutual');
select test.throws('REQ-1324: Fleet does not read the desk', $$ select test.rq6x('rq6d_fleet', 'va_read', 'insurer_desk', '{}') $$, '%Insurance replacements are for%');
select test.throws('REQ-1324: Fleet does not read a card', $$ select test.rq6x('rq6d_fleet', 'va_read', 'insurer_card', jsonb_build_object('insurer_id', (select id from insurers where name = 'Rq6 Desk Mutual'))) $$, '%Insurance replacements are for%');
select test.ok('REQ-1324: the phone finds a company by name', public.server_voice_contacts(test.id('rq6_cs'), '{"q": "rq6 desk"}') @> '[{"name": "Rq6 Desk Mutual", "number": "+19055550166"}]');
select test.ok('REQ-1324: Fleet''s phone search does not', not public.server_voice_contacts(test.id('rq6d_fleet'), '{"q": "rq6 desk"}') @> '[{"name": "Rq6 Desk Mutual"}]');
select test.ok('REQ-1326: the auto insurers are saved with a claims line',
  (select count(*) >= 30 from insurers where is_active and app.insurer_phone_e164(claims_phone) is not null) and exists (select 1 from insurers where name = 'Intact Insurance'));

-- an unknown adjuster calls from a line nobody saved
select app.server_phone_event(jsonb_build_object('event_id', 'rq6d1', 'type', 'call.ringing', 'call_id', 'ACrq6d1', 'quo_id', 'ACrq6d1', 'direction', 'in', 'their_number', '+19055550171', 'status', 'ringing', 'at', now()));
create temp table rq6_t as select id from phone_threads where number = '+19055550171';
select test.throws('REQ-1327: a company is needed', $$ select test.rq6x('rq6_cs', 'va_do', 'insurer_caller_save', jsonb_build_object('thread_id', (select id from rq6_t))) $$, '%Choose the insurance company%');
select test.throws('REQ-1327: Fleet does not save a caller', $$ select test.rq6x('rq6d_fleet', 'va_do', 'insurer_caller_save', jsonb_build_object('thread_id', (select id from rq6_t))) $$, '%Insurance replacements are for%');
select test.rq6x('rq6_cs', 'va_do', 'insurer_caller_save', jsonb_build_object('thread_id', (select id from rq6_t), 'insurer_id', (select id from insurers where name = 'Rq6 Desk Mutual'), 'name', 'Dee Desk'));
select test.eq('REQ-1327: the number is the adjuster''s, the call is on the profile, and the open call shows the claims card',
  (select (select a.phone from insurer_adjusters a where a.name = 'Dee Desk') || '/' || (select count(*) from insurer_contact_log l join phone_activity x on x.id = l.source_id where x.quo_id = 'ACrq6d1')
     || '/' || (select e ->> 'kind' || ' ' || (e ->> 'who') from jsonb_array_elements(test.rq6x('rq6_admin', 'admin_read', 'caller_live', '{}') -> 'calls') e where e ->> 'number' = '+19055550171')),
  '+19055550171/1/insurer Dee Desk (Rq6 Desk Mutual)');
select test.throws('REQ-1327: a saved number is not saved twice', $$ select test.rq6x('rq6_cs', 'va_do', 'insurer_caller_save', jsonb_build_object('thread_id', (select id from rq6_t), 'insurer_id', (select id from insurers where name = 'Rq6 Desk Mutual'))) $$, '%saved already%');
insert into phone_threads (number) values ('+19055550172');
select test.rq6x('rq6_cs', 'va_do', 'insurer_caller_save', jsonb_build_object('thread_id', (select id from phone_threads where number = '+19055550172'),
  'insurer_id', (select id from insurers where name = 'Rq6 Desk Mutual'), 'adjuster_id', (select id from insurer_adjusters where name = 'Dee Desk')));
select test.eq('REQ-1327: a second number keeps the first; both are the adjuster', (select a.phone || '/' || a.phone2 from insurer_adjusters a where a.name = 'Dee Desk')
  || '/' || (app.insurer_for_number('+19055550172') ->> 'label'), '+19055550171/+19055550172/Dee Desk (Rq6 Desk Mutual)');
insert into phone_threads (number, match_kind, renter_id, name) select '+19055550173', 'renter', r.id, 'Rq6 Person' from renters r limit 1;
select test.throws('REQ-1327: a renter''s number never becomes an insurer''s', $$ select test.rq6x('rq6_cs', 'va_do', 'insurer_caller_save', jsonb_build_object('thread_id', (select id from phone_threads where number = '+19055550173'),
  'insurer_id', (select id from insurers where name = 'Rq6 Desk Mutual'))) $$, '%belongs to%');

insert into phone_threads (number) values ('+19055550174'), ('+19055550175'), ('+19055550176');
select test.throws('REQ-1327: an adjuster with two numbers takes no third', $$ select test.rq6x('rq6_cs', 'va_do', 'insurer_caller_save', jsonb_build_object('thread_id', (select id from phone_threads where number = '+19055550174'),
  'insurer_id', (select id from insurers where name = 'Rq6 Desk Mutual'), 'name', 'dee desk')) $$, '%two numbers saved already%');
select test.throws('REQ-1327: Sales, who see the number masked, do not save it', $$ select test.rq6x('rq6_seller', 'va_do', 'insurer_caller_save', jsonb_build_object('thread_id', (select id from phone_threads where number = '+19055550174'),
  'insurer_id', (select id from insurers where name = 'Rq6 Desk Mutual'))) $$, '%saves an insurance company%');
select test.rq6x('rq6_cs', 'va_do', 'insurer_caller_save', jsonb_build_object('thread_id', t.id, 'insurer_id', (select id from insurers where name = 'Rq6 Desk Mutual')))
  from phone_threads t where t.number in ('+19055550174', '+19055550175', '+19055550176');
select test.eq('REQ-1327: three unnamed numbers are all kept as the claims desk', (select count(*)::text from phone_threads where number in ('+19055550174', '+19055550175', '+19055550176')
  and insurer_id = (select id from insurers where name = 'Rq6 Desk Mutual')), '3');

-- nothing automatic goes to an insurer
create temp table rq6_cc as select id, contact_confirm_enabled c from program_settings;
update program_settings set contact_confirm_enabled = true where id is not null;
select test.eq('REQ-1327: an adjuster''s text or email gets no automatic answer', (public.server_inbound_ack('{"channel": "sms", "sender": "+19055550171", "body": "We approved the extension"}') ->> 'why') || '/'
  || (public.server_auto_reply_gate('{"channel": "sms", "sender": "+19055550171"}') ->> 'allowed') || '/' || (select count(*) from phone_outbox where to_number = '+19055550171'), 'an insurance company/false/0');
select test.ok('REQ-1327: no automatic text is queued to one, a person''s own is', app.phone_outbox_put('+19055550171', 'Automatic', 'missed_call') is null
  and (app.phone_outbox_put('+19055550171', 'From a person', 'staff', p_by => test.id('rq6_cs'))).id is not null);
update program_settings s set contact_confirm_enabled = x.c from rq6_cc x where s.id = x.id;

-- the alert, and who sees the card, on calls placed and taken in the Quo app
select app.server_phone_event(jsonb_build_object('event_id', 'rq6d2', 'type', 'call.ringing', 'call_id', 'ACrq6d2', 'quo_id', 'ACrq6d2', 'direction', 'out', 'their_number', '+19055550166', 'status', 'ringing', 'at', now(), 'user_id', 'USrq6none'));
create function test.rq6alerts(p text) returns text language sql stable as $$
  select coalesce(string_agg(e.payload ->> 'rule' || ' ' || (e.payload ->> 'path_admin'), ',' order by e.id), 'none') from app_events e
   where e.payload ->> 'rule' like 'insurer_on_call%' and e.entity_id = (select id from phone_activity where quo_id = p) $$;
select test.eq('REQ-1328: a call placed in the Quo app by nobody we can name alerts the Admins, with the link that opens the claims', test.rq6alerts('ACrq6d2'),
  'insurer_on_call_admin /admin/insurance-replacements?insurer_call=' || (select id from insurers where name = 'Rq6 Desk Mutual'));
select test.eq('REQ-1324: that call shows to customer service too, not to Fleet',
  (select string_agg((exists (select 1 from jsonb_array_elements(test.rq6x(u, 'va_read', 'caller_live', '{}') -> 'calls') e where e ->> 'number' = '+19055550166'))::text, '/' order by u) from unnest(array['rq6_cs', 'rq6d_fleet']) u), 'true/false');
update staff_profiles set quo_user_id = 'USrq6cs' where user_id = test.id('rq6_cs');
select app.server_phone_event(jsonb_build_object('event_id', 'rq6d3', 'type', 'call.ringing', 'call_id', 'ACrq6d3', 'quo_id', 'ACrq6d3', 'direction', 'out', 'their_number', '+19055550171', 'status', 'ringing', 'at', now(), 'user_id', 'USrq6cs'));
select test.ok('REQ-1328: the person on the call gets it, not the Admins', test.rq6alerts('ACrq6d3') like 'insurer_on_call /admin%' and test.rq6alerts('ACrq6d3') not like '%,%');
select app.server_phone_event(jsonb_build_object('event_id', 'rq6d4', 'type', 'call.completed', 'call_id', 'ACrq6d4', 'quo_id', 'ACrq6d4', 'direction', 'out', 'their_number', '+19055550166', 'status', 'completed', 'at', now() - interval '5 minutes', 'completed_at', now(), 'duration', 60));
select test.eq('REQ-1328: a call already over sends nothing', test.rq6alerts('ACrq6d4'), 'none');

-- ================================================================ REQ-1357, REQ-1358 (7573): missed calls and voicemails answered
create temp table rq6_mc as select id, auto_reply_sms r, auto_reply_quiet_from_hour f, auto_reply_quiet_until_hour u from program_settings;
update program_settings set auto_reply_sms = true, auto_reply_quiet_from_hour = 0, auto_reply_quiet_until_hour = 0 where id is not null;
update phone_provider_state set quo_ok_at = now(), quo_failed_at = null where id;
create temp table rq6_r as select b.id as booking, b.renter_id as renter from bookings b join renters r on r.id = b.renter_id where b.id = (test.rq6b('past')).id;
insert into phone_threads (number, match_kind, renter_id, name) select '+19055550181', 'renter', renter, 'Rq6 Caller' from rq6_r;
create function test.rq6miss(p_id text, p_from text, p_vm text) returns void language plpgsql as $$ begin
  perform app.server_phone_event(jsonb_build_object('event_id', p_id || 'a', 'type', 'call.missed', 'call_id', p_id, 'quo_id', p_id, 'direction', 'in', 'their_number', p_from, 'status', 'missed', 'at', now() - interval '1 minute', 'missed', true));
  if p_vm is not null then perform app.server_phone_event(jsonb_build_object('event_id', p_id || 'v', 'type', 'call.voicemail.completed', 'call_id', p_id, 'quo_id', p_id, 'direction', 'in', 'their_number', p_from, 'at', now(), 'voicemail_text', p_vm)); end if;
end $$;
create function test.rq6mid(p_id text) returns uuid language sql stable as $$ select id from phone_activity where quo_id = p_id $$;
select test.rq6miss('ACrq6m1', '+19055550181', 'Hi, I am here for the pickup');
select test.rq6miss('ACrq6m2', '+16475558182', null);
select test.rq6miss('ACrq6m3', (select app.phone_e164(claims_phone) from insurers where name like 'Primmum%'), 'Please call me about the claim');
create temp table rq6_due as select e from jsonb_array_elements(public.server_missed_call_due(50)) e;
select test.eq('REQ-1357: a voicemail is due at once, with its words; a call without one waits; an insurer''s is only for a person',
  (select count(*) filter (where e ->> 'id' = test.rq6mid('ACrq6m1')::text and e ->> 'voicemail' = 'Hi, I am here for the pickup') || '/' || count(*) filter (where e ->> 'id' = test.rq6mid('ACrq6m2')::text) from rq6_due)
  || '/' || (select e ->> 'hold' from rq6_due where e ->> 'id' = test.rq6mid('ACrq6m3')::text), '1/0/an insurance company');
create function test.rq6claim(p_id text) returns text language sql stable as $$ select extract(epoch from claimed_at)::text from missed_call_replies where activity_id = test.rq6mid(p_id) $$;
select test.eq('REQ-1357: a run that lost the call to a newer one changes nothing', public.server_missed_call_done(jsonb_build_object('id', test.rq6mid('ACrq6m1'), 'claim', '1', 'answer', 'How can we help?')) ->> 'ok', 'false');
create temp table rq6_ins as select public.server_missed_call_done(jsonb_build_object('id', test.rq6mid('ACrq6m3'), 'claim', test.rq6claim('ACrq6m3'), 'answer', 'Hello', 'person', true, 'topic', 'insurer')) d;
select test.eq('REQ-1357: an answer for an insurer is never sent, its voicemail goes to a person', (select jsonb_array_length(d -> 'send') from rq6_ins)
  || '/' || (select status || '/' || (outbox_id is null)::text from missed_call_replies where activity_id = test.rq6mid('ACrq6m3')), '0/person/true');
create temp table rq6_done as select public.server_missed_call_done(jsonb_build_object('id', test.rq6mid('ACrq6m1'), 'claim', test.rq6claim('ACrq6m1'), 'answer', 'Hi, your pickup is today.', 'how', 'code', 'topic', 'handover', 'person', true, 'urgent', true, 'why', 'Their pickup is today')) d;
select test.ok('REQ-1357: the reply is one text to the caller', (select d -> 'send' -> 0 ->> 'to' = '+19055550181' and d -> 'send' -> 0 ->> 'body' = 'Hi, your pickup is today.' from rq6_done));
select test.ok('REQ-1358: a person is alerted, and the call-back task has the voicemail and the reply',
  exists (select 1 from app_events where payload ->> 'rule' = 'missed_call_person')
  and exists (select 1 from tasks k join phone_threads t on k.dedupe_key = 'phone_missed:' || t.id where t.number = '+19055550181' and k.detail like '%I am here for the pickup%' and k.detail like '%your pickup is today%'));
select test.eq('REQ-1357: the same call is never answered twice', public.server_missed_call_done(jsonb_build_object('id', test.rq6mid('ACrq6m1'), 'claim', test.rq6claim('ACrq6m1'), 'answer', 'Again')) ->> 'ok', 'false');
-- the text is refused and there is no email: a person calls
update missed_call_replies set due_at = now() where activity_id = test.rq6mid('ACrq6m2');
select test.ok('REQ-1358: the phone job runs when a missed call is due', (app.server_jobs_due() ->> 'phone')::boolean);
select public.server_missed_call_due(50);
select public.server_missed_call_done(jsonb_build_object('id', test.rq6mid('ACrq6m2'), 'claim', test.rq6claim('ACrq6m2'), 'answer', 'How can we help?', 'how', 'code', 'topic', 'none'));
select public.server_phone_sent(jsonb_build_object('id', o.id, 'ok', false, 'error', 'try later')) from phone_outbox o where to_number = '+16475558182';
select test.eq('REQ-1358: a text that is tried again is nobody''s yet', (select o.status || '/' || m.status from missed_call_replies m join phone_outbox o on o.id = m.outbox_id where m.activity_id = test.rq6mid('ACrq6m2')), 'queued/sent');
select public.server_phone_sent(jsonb_build_object('id', o.id, 'ok', false, 'permanent', true, 'error', 'refused')) from phone_outbox o where to_number = '+16475558182';
select test.eq('REQ-1358: a reply that could not reach them becomes a person''s', (select status || '/' || coalesce(answer, 'none') from missed_call_replies where activity_id = test.rq6mid('ACrq6m2')), 'person/none');
-- taken by Quo, not delivered by the phone company: a person's again
select test.rq6miss('ACrq6m6', '+16475558186', 'Do you have a van');
create temp table rq6_van as select e ->> 'claim' c, e ->> 'hold' h from jsonb_array_elements(public.server_missed_call_due(50)) e where e ->> 'id' = test.rq6mid('ACrq6m6')::text;
create temp table rq6_van2 as select public.server_missed_call_done(jsonb_build_object('id', test.rq6mid('ACrq6m6'), 'claim', c, 'answer', 'Yes, see carmacars.ca/cars', 'how', 'code', 'topic', 'rent')) from rq6_van;
select public.server_phone_sent(jsonb_build_object('id', m.outbox_id, 'ok', true, 'quo_id', 'MSrq6m6')) from missed_call_replies m where m.activity_id = test.rq6mid('ACrq6m6');
update phone_activity set status = 'undelivered' where quo_id = 'MSrq6m6';
select test.eq('REQ-1358: a reply the phone company did not deliver becomes a person''s', (select status from missed_call_replies where activity_id = test.rq6mid('ACrq6m6')), 'person');
select test.rq6miss('ACrq6m7', '+18005550187', 'Hello there');
select test.rq6miss('ACrq6m8', '+16475558188', 'This is Karen, Economical, about a rental');
select test.eq('REQ-1357: no text to a toll-free number, nor to one that names an insurance company', (select string_agg(e ->> 'hold', ', ' order by e ->> 'hold') from jsonb_array_elements(public.server_missed_call_due(50)) e where e ->> 'id' in (test.rq6mid('ACrq6m7')::text, test.rq6mid('ACrq6m8')::text)),
  'a number our automatic texts do not go to, they name an insurance company');
-- a person called back first: nothing is sent
select test.rq6miss('ACrq6m4', '+19055550184', 'Do you have an SUV');
insert into phone_activity (thread_id, kind, direction, started_at) select id, 'call', 'out', now() from phone_threads where number = '+19055550184';
select public.server_missed_call_due(50);
select test.eq('REQ-1357: nothing goes out when a person called them back', (select status || ': ' || reason from missed_call_replies where activity_id = test.rq6mid('ACrq6m4')), 'skipped: a person answered them already');
insert into phone_activity (thread_id, kind, direction, started_at) select id, 'call', 'out', now() from phone_threads where number = '+19055550181';
select test.eq('REQ-1357: a reply still waiting is dropped once a person called back', (select app.text_drop_reason(o) from phone_outbox o join missed_call_replies m on m.outbox_id = o.id where m.activity_id = test.rq6mid('ACrq6m1')), 'not sent: a person answered them already');
-- 7574: picked up, and nobody on our side spoke: a missed call, never one a person answered
create function test.rq6silent(p_id text, p_from text, p_secs integer, p_transcript jsonb) returns text language plpgsql as $$ begin
  insert into phone_threads (number, match_kind) values (p_from, 'unknown') on conflict (number) do nothing;
  insert into phone_activity (thread_id, kind, direction, quo_id, started_at, answered_at, duration_seconds)
  select id, 'call', 'in', p_id, now() - interval '3 minutes', now() - interval '3 minutes', p_secs from phone_threads where number = p_from;
  update phone_activity set transcript = p_transcript where quo_id = p_id;
  return coalesce((select status from missed_call_replies where activity_id = test.rq6mid(p_id)), 'none');
end $$;
select test.eq('REQ-1357: a short call where only the caller spoke waits for a reply; not one we talked in, a long one, one whose speaker is unknown or one with no transcript yet',
  concat_ws('/', test.rq6silent('ACrq6s1', '+16475558191', 5, '[{"who":"them","text":"Hello?"},{"who":"them","text":"Hello?"}]'),
    test.rq6silent('ACrq6s2', '+16475558192', 5, '[{"who":"them","text":"Hello?"},{"who":"us","text":"Hi, CarmaCars"}]'),
    test.rq6silent('ACrq6s3', '+16475558193', 90, '[{"who":"them","text":"Hello?"}]'),
    test.rq6silent('ACrq6s4', '+16475558194', 5, '[{"who":"call","text":"Hello?"}]'),
    test.rq6silent('ACrq6s5', '+16475558195', 5, null)), 'waiting/none/none/none/none');
-- the missed call before it is still answered: a silent pick-up is nobody; three tries reach a person
select test.rq6miss('ACrq6s6', '+16475558191', null);
select test.rq6silent('ACrq6s7', '+16475558191', 4, '[{"who":"them","text":"Hello?"}]');
update missed_call_replies set due_at = now() where activity_id in (test.rq6mid('ACrq6s1'), test.rq6mid('ACrq6s6'), test.rq6mid('ACrq6s7'));
create temp table rq6_s as select e from jsonb_array_elements(public.server_missed_call_due(50)) e;
select test.eq('REQ-1358: silent pick-ups count as tries, and a burst of calls gets one reply',
  (select count(*) || '/' || max((e ->> 'calls')::int) from rq6_s where e ->> 'id' in (test.rq6mid('ACrq6s1')::text, test.rq6mid('ACrq6s6')::text, test.rq6mid('ACrq6s7')::text)), '1/3');
-- what was said on a silent pick-up is read as a voicemail is: an insurer we do not know gets nothing
select test.rq6silent('ACrq6s8', '+16475558196', 20, '[{"who":"them","text":"This is Jane"},{"who":"them","text":"from Economical about a file"}]');
update missed_call_replies set due_at = now() where activity_id = test.rq6mid('ACrq6s8');
select test.eq('REQ-1357: the words of a silent pick-up are handed over, and an insurer they name is written nothing',
  (select concat_ws('|', e ->> 'heard', e ->> 'hold', e ->> 'voicemail') from jsonb_array_elements(public.server_missed_call_due(50)) e where e ->> 'id' = test.rq6mid('ACrq6s8')::text),
  'This is Jane from Economical about a file|they name an insurance company');
-- 7575: a silent pick-up, or Quo's own fixed text, is nobody getting back to them: the To do stays; a call we talked in closes it
create function test.rq6todo(p_from text) returns boolean language sql as $$
  select exists (select 1 from app.dh_resolved_tasks() d join tasks k on k.id = d.task_id join phone_threads t on t.id = k.related_id where t.number = p_from and k.task_type = 'phone_missed_call') $$;
insert into phone_threads (number, match_kind) values ('+16475558197', 'unknown'), ('+16475558198', 'unknown');
insert into tasks (task_type, queue, title, status, priority, related_table, related_id, created_at)
select 'phone_missed_call', 'cs', 'rq6 missed ' || number, 'open', 'normal', 'phone_threads', id, now() - interval '1 hour' from phone_threads where number in ('+16475558197', '+16475558198');
select test.rq6silent('ACrq6s9', '+16475558197', 5, '[{"who":"them","text":"Hello?"}]');
select test.rq6silent('ACrq6s10', '+16475558198', 5, '[{"who":"us","text":"Hi, CarmaCars"}]');
select test.eq('REQ-1357: the call-back To do stays after a silent pick-up and closes after a call we talked in',
  test.rq6todo('+16475558197')::text || '/' || test.rq6todo('+16475558198')::text, 'false/true');
insert into phone_activity (thread_id, kind, direction, quo_user_id, body, started_at)
select id, 'text', 'out', 'USrq6', 'Hey! Thanks for messaging CarmaCars, we''ll get back to you shortly.', now() from phone_threads where number = '+16475558197';
select test.eq('REQ-1357: the phone line''s own greeting is not a person', (select app.missed_call_person_since(id, now() - interval '1 hour') from phone_threads where number = '+16475558197'), false);
-- REQ-1462: the transcript of a call we made never makes it theirs, and who we just texted or called gets no automatic text
select app.server_phone_event(jsonb_build_object('event_id', 'rq1462a', 'type', 'call.completed', 'call_id', 'ACrq1462a', 'quo_id', 'ACrq1462a', 'direction', 'out', 'their_number', '+16475558201', 'status', 'completed', 'at', now() - interval '2 minutes', 'answered_at', now() - interval '2 minutes', 'duration', 10));
select app.server_phone_event(jsonb_build_object('event_id', 'rq1462' || d, 'type', 'call.transcript.completed', 'call_id', 'ACrq1462a', 'quo_id', 'ACrq1462a', 'direction', nullif(d, 'none'), 'their_number', '+16475558201', 'transcript', '[{"who":"them","text":"Your call has been forwarded to voice mail"}]'::jsonb)) from unnest(array['none', 'in']) d;
select test.eq('REQ-1462: a call we made stays ours and gets no missed-call reply', (select direction from phone_activity where quo_id = 'ACrq1462a') || '/' || (select count(*) from missed_call_replies where activity_id = test.rq6mid('ACrq1462a')), 'out/0');
insert into phone_threads (number, match_kind) values ('+16475558202', 'unknown'), ('+16475558203', 'unknown');
insert into phone_activity (thread_id, kind, direction, body, started_at) select id, 'text', 'out', case number when '+16475558202' then 'Your offer is ready' else 'Sorry, we missed your call.' end, now() - interval '20 minutes' from phone_threads where number in ('+16475558202', '+16475558203');
select test.rq6miss('ACrq1462b', '+16475558202', null), test.rq6miss('ACrq1462c', '+16475558203', null);
update missed_call_replies set due_at = now() where activity_id in (test.rq6mid('ACrq1462b'), test.rq6mid('ACrq1462c'));
select test.eq('REQ-1462: they call right after our text: no automatic text; the phone line''s own text does not count',
  (select string_agg(coalesce(e ->> 'hold', 'none'), ' / ' order by e ->> 'hold') from jsonb_array_elements(public.server_missed_call_due(50)) e where e ->> 'id' in (test.rq6mid('ACrq1462b')::text, test.rq6mid('ACrq1462c')::text)), 'we had just texted or called them / none');
select test.ok('REQ-1357: the replies are read by the server only', not has_table_privilege('authenticated', 'missed_call_replies', 'select') and not has_function_privilege('anon', 'public.server_missed_call_due(integer)', 'execute'));
update program_settings s set auto_reply_sms = x.r, auto_reply_quiet_from_hour = x.f, auto_reply_quiet_until_hour = x.u from rq6_mc x where s.id = x.id;
update program_settings s set phone_enabled = x.e from rq6_ps2 x where s.id = x.id;

-- ================================================================ REQ-1495 (7901): a call with an insurer updates its rentals by itself
create function test.rq14(p_claim text, p_name text, p_pick timestamptz, p_ret timestamptz, p_rate bigint) returns bookings language plpgsql as $$ declare j jsonb; b bookings; begin
  j := app.insurer_rental_create(test.id('rq6_cs'), jsonb_build_object('renter_name', p_name, 'renter_phone', '6475550' || lpad((abs(hashtext(p_claim)) % 1000)::text, 3, '0'), 'insurer_id', test.rq6v('ins') #>> '{}',
    'claim_number', p_claim, 'pickup_at', p_pick, 'return_at', p_ret, 'daily_rate_cents', p_rate, 'car', jsonb_build_object('year', 2021, 'make', 'Kia', 'model', 'Rio')));
  perform set_config('session_replication_role', 'replica', true);
  update bookings set status = 'on_rent', blocks_calendar = true where booking_number = j ->> 'booking_number' returning * into b;
  update insurer_authorizations set created_at = p_pick where booking_id = b.id;
  perform set_config('session_replication_role', 'origin', true);
  return b; end $$;
create table test.rq14b as
  select x.k, b.* from (values
    ('jetta', '7015550161', 'Quill Harrowgate', timestamptz '2026-03-02 21:15-05', timestamptz '2026-04-01 21:15-04'),
    ('jeep', '7015550162', 'Ines Marblewood', timestamptz '2026-03-07 01:00-05', timestamptz '2026-04-06 01:00-04'),
    ('open', '7015550163', 'Tobin Larkmeadow', timestamptz '2026-03-01 10:00-05', timestamptz '2026-03-31 10:00-04'),
    ('sent', '7015550164', 'Vera Stonebrook', timestamptz '2026-03-01 10:00-05', timestamptz '2026-03-31 10:00-04')) x(k, c, n, p, r) cross join lateral test.rq14(c, n, p, r, 6000) b;
create function test.rq14n(p text) returns text language sql as $$ select booking_number from test.rq14b where k = p $$;
create function test.rq14l(p text) returns text language sql as $$ select (select string_agg(concat_ws(' ', e ->> 'quantity', e ->> 'rate_cents'), ', ' order by o) from jsonb_array_elements(app.insurer_working(i) -> 'lines') with ordinality z(e, o))
  || ' = ' || (app.insurer_lines_sum(app.insurer_working(i) -> 'lines') + (app.insurer_working(i) ->> 'hst_cents')::bigint) from test.rq14b b, app.insurer_live_invoice(b.id) i where b.k = p $$;
select app.insurer_invoice_save(test.id('rq6_fin'), jsonb_build_object('booking', test.rq14n('jeep'), 'lines', '[{"description": "Replacement rental", "quantity": 30, "rate_cents": 6000}, {"description": "Winter tire fee", "quantity": 30, "rate_cents": 1200}, {"description": "Delivery", "amount_cents": 12000}]'::jsonb));
select app.insurer_invoice_save(test.id('rq6_fin'), jsonb_build_object('booking', test.rq14n('sent'), 'lines', '[{"description": "Replacement rental", "quantity": 10, "rate_cents": 6000}]'::jsonb));
select app.insurer_invoice_send(test.id('rq6_fin'), jsonb_build_object('booking', test.rq14n('sent'), 'email', false));
select test.rq14l('sent') as rq14_sent \gset
create temp table rq14_roles as select role, enabled, user_id from agent_roles;
update agent_roles set enabled = role = 'cs', user_id = case role when 'cs' then test.id('rq6_cs') else user_id end;
insert into phone_threads (number, match_kind) values ('+18665550101', 'unknown'), ('+16475550102', 'unknown'), ('+18665550103', 'unknown');
create function test.rq14call(p_id text, p_number text, p_at timestamptz, p_lines text[]) returns uuid language sql as $$
  insert into phone_activity (thread_id, kind, direction, quo_id, started_at, ended_at, duration_seconds, transcript)
  select id, 'call', 'out', p_id, p_at, p_at + interval '9 minutes', 540, (select jsonb_agg(jsonb_build_object('who', split_part(l, ':', 1), 'text', btrim(substr(l, strpos(l, ':') + 1))) order by o) from unnest(p_lines) with ordinality z(l, o)) from phone_threads where number = p_number returning id $$;
select test.rq14call('ACrq14a', '+18665550101', '2026-03-23 15:01-04', array['them:The claims department.', 'us:The first one is (701) 555-0161.', 'them:47?', 'us:Plus winter tire, plus a few other fees.', 'them:$4 VLS and $15 vintage.',
  'us:Are you able to make it the twenty fifth?', 'them:I can tell you a little twenty fifth.', 'us:So twenty four days, $15, winter tire fee, $4 VLS, and $47 per day plus tax.', 'them:Mhmm.', 'them:Just send us an email after that.',
  'us:The third one is 70155 5 0162.', 'them:It was decided it was not at fault.', 'them:I think the $17 works.', 'them:And the CDW, we can do $19.99.', 'us:The VLF?', 'them:$4 BLF plus 17.', 'them:The maximum I can go is 40.',
  'us:You guys also pay for delivery and after hours?', 'them:No.', 'them:I can do this one till the March 27.', 'us:And 7015550163.', 'them:That one is under investigation. The adjuster will call you back.', 'us:Last, 7015550164.', 'them:I can do 45 till March 28.']) as rq14_a \gset
select test.rq14call('ACrq14b', '+16475550102', '2026-03-23 15:20-04', array['them:Hi, is the Jetta free?', 'us:Yes.']) as rq14_b \gset
select app.insurer_calls_sweep('2026-03-23 15:20-04');
select test.eq('REQ-1495: a call from a number nobody saved is read when it names a claim; a customer''s call is not',
  (select r.heard @> array[test.rq14n('jetta'), test.rq14n('jeep'), test.rq14n('open'), test.rq14n('sent')] and cardinality(r.heard) = 4 and e.role = 'cs' and e.status = 'queued' from insurer_call_reads r join agent_escalations e on e.id = r.agent_item where r.activity_id = :'rq14_a')::text
    || '/' || (select count(*) from insurer_call_reads where activity_id = :'rq14_b'), 'true/0');
select app.insurer_calls_sweep('2026-03-23 15:25-04');
select test.eq('REQ-1495: once for each call', (select count(*) from agent_escalations where source = 'insurer_call' and source_ref = :'rq14_a'), 1::bigint);
select app.insurer_call_record(test.id('rq6_cs'), jsonb_build_object('call', :'rq14_a', 'claims', jsonb_build_array(
  jsonb_build_object('booking', test.rq14n('jetta'), 'daily_rate_cents', 4700, 'vlf_cents', 400, 'winter_cents', 1500, 'through', '2026-03-25', 'days', 24, 'stated_total_cents', 178992,
    'quotes', '{"rate": "47?", "vlf": "$4 VLS and $15 vintage.", "winter": "$4 VLS and $15 vintage.", "through": "I can tell you a little twenty fifth.", "days": "So twenty four days, $15"}'::jsonb),
  jsonb_build_object('booking', test.rq14n('jeep'), 'daily_rate_cents', 4000, 'vlf_cents', 400, 'winter_cents', 1700, 'ldw_cents', 1999, 'through', '2026-03-27', 'delivery_covered', false, 'at_fault', 'no',
    'quotes', '{"rate": "The maximum I can go is 40.", "vlf": "$4 BLF plus 17.", "winter": "I think the $17 works.", "ldw": "And the CDW, we can do $19.99.", "through": "I can do this one till the March 27.", "delivery": "You guys also pay for delivery and after hours? No.", "at_fault": "It was decided it was not at fault."}'::jsonb),
  jsonb_build_object('booking', test.rq14n('open'), 'note', 'Under investigation.', 'call_back', 'The adjuster promised a call. Ask what was decided.'),
  jsonb_build_object('booking', test.rq14n('sent'), 'daily_rate_cents', 4500, 'through', '2026-03-28', 'quotes', '{"rate": "I can do 45 till March 28.", "through": "I can do 45 till March 28."}'::jsonb)))) as rq14_out \gset
select test.eq('REQ-1495: days, rate and fees as agreed, 23 days counted and 24 said', test.rq14l('jetta'), '24 4700, 24 400, 24 1500 = 178992');
select test.eq('REQ-1495: the fee on the invoice changes, the missing ones are added, delivery comes off', test.rq14l('jeep'), '20 4000, 20 1700, 20 400, 20 1999 = 183037');
select test.eq('REQ-1495: the last day, the rate and the insurer''s words are kept with the authorization', (select concat_ws('/', a.days, a.covered_to, a.daily_rate_cents, a.authorized_on, a.note like '%maximum I can go is 40%', b.insurer_at_fault)
  from bookings b join insurer_authorizations a on a.booking_id = b.id where b.booking_number = test.rq14n('jeep') order by a.seq desc limit 1), '20/2026-03-27/4000/2026-03-23/t/no');
select test.eq('REQ-1496: an earlier last day is shown to the agents; the return and what the renter owes stay', (select concat_ws('/', app.api_booking_row(b.id) ->> 'insurer_covered_to', b.return_at = o.return_at, app.api_booking_row(b.id) ->> 'owed_cents')
  from bookings b join test.rq14b o on o.id = b.id where o.k = 'jeep'), '2026-03-27/t/0');
select test.eq('REQ-1495: a sent invoice and its rental stay; the figures wait on one To do with the call back',
  (select concat_ws('/', count(*), bool_and(queue = 'admin'), bool_and(detail like '%' || test.rq14n('sent') || ': invoice % is already sent%$45.00 a day%'), bool_and(detail like '%' || test.rq14n('open') || ': call back.%'), bool_and(detail not like '%' || test.rq14n('jeep') || '%'))
     from tasks where dedupe_key = 'insurer_call:' || :'rq14_a' and status = 'open') || '/' || (test.rq14l('sent') = :'rq14_sent') || '/' || (select insurer_authorized_daily_rate_cents from bookings where booking_number = test.rq14n('sent')), '1/t/t/t/t/true/6000');
select test.eq('REQ-1495: the same call again changes nothing', (select string_agg(distinct e ->> 'result', ',') from jsonb_array_elements(app.insurer_call_record(test.id('rq6_cs'), jsonb_build_object('call', :'rq14_a', 'claims',
  jsonb_build_array(jsonb_build_object('booking', test.rq14n('jetta'), 'daily_rate_cents', 4700, 'quotes', '{"rate": "47?"}'::jsonb)))) -> 'claims') e), 'already recorded');

-- words the insurer never said, words that say another number, our own words, an authorization entered since, a transcript with no speakers: nothing is saved
select test.rq14call('ACrq14c', '+18665550101', '2026-03-24 10:00-04', array['us:About 7015550163, can you do 52 a day?', 'them:I can do 50.', 'them:Until March 26.', 'them:I cannot do 54.', 'them:Five more days.']) as rq14_c \gset
insert into insurer_call_reads (activity_id) values (:'rq14_c');
create function test.rq14try(p_call uuid, p jsonb) returns text language plpgsql as $$ declare v text; begin
  begin select e ->> 'result' into v from jsonb_array_elements(app.insurer_call_record(test.id('rq6_cs'), jsonb_build_object('call', p_call, 'claims', jsonb_build_array(p || jsonb_build_object('booking', test.rq14n('open'))))) -> 'claims') e;
    raise exception 'undo'; exception when others then if sqlerrm <> 'undo' then v := sqlerrm; end if; end; return v; end $$;
select test.eq('REQ-1495: a figure needs the insurer''s own words with that number in them', concat_ws(', ',
  test.rq14try(:'rq14_c', '{"daily_rate_cents": 5000, "quotes": {"rate": "I can do 50."}}'), test.rq14try(:'rq14_c', '{"daily_rate_cents": 5200, "quotes": {"rate": "can you do 52 a day?"}}'),
  test.rq14try(:'rq14_c', '{"daily_rate_cents": 5200, "quotes": {"rate": "I can do 50."}}'), test.rq14try(:'rq14_c', '{"daily_rate_cents": 5500, "quotes": {"rate": "I can do 55."}}'),
  test.rq14try(:'rq14_c', '{"through": "2026-04-26", "quotes": {"through": "Until March 26."}}'), test.rq14try(:'rq14_c', '{"daily_rate_cents": 5000, "unclear": "They asked for a form", "quotes": {"rate": "I can do 50."}}')),
  'updated, to check, to check, to check, to check, updated');
select test.eq('REQ-1495: a day is no amount, a refusal is no yes, and days on top are not days in all', concat_ws(', ', test.rq14try(:'rq14_c', '{"daily_rate_cents": 2600, "quotes": {"rate": "Until March 26."}}'),
  test.rq14try(:'rq14_c', '{"daily_rate_cents": 5400, "quotes": {"rate": "I cannot do 54."}}'), test.rq14try(:'rq14_c', '{"days": 5, "quotes": {"days": "Five more days."}}')), 'to check, to check, to check');
-- Dec 31 2026: a spoken day comes out as 03/29/2025, month first and with the wrong year; nothing said about fault is no question
select test.rq14call('ACrq14g', '+18665550101', '2026-03-24 10:30-04', array['us:About 7015550163.', 'them:Last date would be the 03/29/2025.']) as rq14_g \gset
insert into insurer_call_reads (activity_id) values (:'rq14_g');
select test.eq('REQ-1495: a day written in numbers is taken with the year of the call, and fault not talked about opens nothing', concat_ws(', ',
  test.rq14try(:'rq14_g', '{"through": "2026-03-29", "at_fault": "unknown", "quotes": {"through": "Last date would be the 03/29/2025."}}'),
  test.rq14try(:'rq14_g', '{"through": "2026-03-28", "quotes": {"through": "Last date would be the 03/29/2025."}}')), 'updated, to check');
update phone_activity set transcript = (select jsonb_agg(e || '{"who": "call"}') from jsonb_array_elements(transcript) e) where id = :'rq14_c';
select test.eq('REQ-1495: a transcript that does not say who speaks saves nothing', test.rq14try(:'rq14_c', '{"daily_rate_cents": 5000, "quotes": {"rate": "I can do 50."}}'), 'to check');
update bookings set notes = 'LEAVE THIS CLAIM ALONE' where booking_number = test.rq14n('open');
select test.eq('REQ-1495: a rental that is kept as it is is left alone', test.rq14try(:'rq14_c', '{"note": "x"}'), 'left alone');
update bookings set notes = null where booking_number = test.rq14n('open');

-- REQ-1496: the renter of an insurance rental gets no new agreement, price or fee email, whoever changed it; a person can still send it again
insert into agreement_versions (id, booking_id, version_no, kind, material, status, changes, snapshot, snapshot_sha)
select test.id('rq14_v'), b.id, 2, 'change', false, 'filed', '[{"key": "dates.return_at"}]', '{}', repeat('a', 64) from test.rq14b b where k = 'jetta';
select test.eq('REQ-1496: a new version of the agreement is filed without an email; sent again by a person it goes',
  app.agreement_version_notify(test.id('rq14_v')) || '/' || (select count(*) from app_events where entity_id = test.id('rq14_v')) || '/' || app.agreement_version_notify(test.id('rq14_v'), true), '0/0/1');
insert into notification_outbox (code, category, priority, audience, channel, to_address, booking_id, dedupe_key)
select 'renter_price_changed', 'transactional', 1, 'renter', 'email', 'rq14@example.test', b.id, 'rq14_price' from test.rq14b b where k = 'jetta';
select test.eq('REQ-1495: the last day they said stays when only the rate changes', (select app.insurer_covered_to(b)::text from test.rq14b o join bookings b on b.id = o.id where o.k = 'jetta'), '2026-03-25');
select test.eq('REQ-1496: nor a changed price, by email or by text', (select status || '/' || coalesce(sms_planned, false) from notification_outbox where dedupe_key = 'rq14_price'), 'skipped/false');
select test.throws('REQ-1495: an email to an adjuster that names us is refused', format($$select app.booking_email_send(test.id('rq6_admin'), '{"booking": "%s", "to": "adjuster", "subject": "Hi", "body": "From CarmaCars"}')$$, test.rq14n('jetta')), '%take the name CarmaCars out%');

-- a later change of days moves the lines of the same draft: the rental is billed once
begin;
select app.insurer_rental_update(test.id('rq6_cs'), jsonb_build_object('booking', test.rq14n('jetta'), 'authorized_days', 26, 'authorized_daily_rate_cents', 4700, 'record_authorization', true)) is not null as rq14_later \gset
select test.rq14l('jetta') as rq14_later \gset
rollback;
select test.eq('REQ-1495: a later change of days bills the rental once', :'rq14_later', '26 4700, 26 400, 26 1500 = 193908');

-- a claim named in the call and left out waits for a person until it is recorded
select test.rq14call('ACrq14f', '+18665550103', '2026-03-24 09:00-04', array['us:7015550163 and 7015550164.', 'them:Mhmm.']) as rq14_f \gset
insert into insurer_call_reads (activity_id, heard) values (:'rq14_f', array[test.rq14n('open'), test.rq14n('sent')]);
select app.insurer_call_record(test.id('rq6_cs'), jsonb_build_object('call', :'rq14_f', 'claims', jsonb_build_array(jsonb_build_object('booking', test.rq14n('open'), 'note', 'Named.'))));
select test.eq('REQ-1495: a named claim that was left out is one To do', (select r.status || '/' || array_to_string(r.waits, ',') || '/' || (select count(*) from tasks where dedupe_key = 'insurer_call:' || :'rq14_f' and status = 'open') from insurer_call_reads r where activity_id = :'rq14_f'), 'check/' || test.rq14n('sent') || '/1');
select app.insurer_call_record(test.id('rq6_cs'), jsonb_build_object('call', :'rq14_f', 'claims', jsonb_build_array(jsonb_build_object('booking', test.rq14n('sent'), 'note', 'Named.'))));
select test.eq('REQ-1495: recorded after all, its To do closes', (select status from tasks where dedupe_key = 'insurer_call:' || :'rq14_f'), 'done');

-- the renter hears the last day once; an agent that skipped the call leaves it to a person; a later call closes the To do
select app.insurer_calls_sweep('2026-03-23 16:00-04'); select app.insurer_calls_sweep('2026-03-23 16:30-04');
select test.eq('REQ-1495: each renter whose last day changed is told once', (select count(*) || '/' || bool_or(source_ref = 'end:' || (select id from test.rq14b where k = 'jeep') || ':2026-03-27') from agent_escalations where source_ref like 'end:%' and split_part(source_ref, ':', 2) in (select id::text from test.rq14b)), '2/true');
-- new days typed by a person: the connector asks for the last day, and the renter is told only a day that was said
begin;
select test.throws('REQ-1496: new days through the connector need the last day', format($$select app.insurer_tool_run(test.id('rq6_cs'), 'insurer_rental_update', '{"booking": "%s", "authorized_days": 22}')$$, test.rq14n('jeep')), '%Give authorized_through%');
select app.insurer_rental_update(test.id('rq6_cs'), jsonb_build_object('booking', test.rq14n('jeep'), 'authorized_days', 22)) is not null as rq14_x \gset
select app.insurer_calls_sweep('2026-03-23 17:00-04');
select count(*) as rq14_counted from agent_escalations where source_ref like 'end:%' and split_part(source_ref, ':', 2) in (select id::text from test.rq14b) \gset
select app.insurer_tool_run(test.id('rq6_cs'), 'insurer_rental_update', jsonb_build_object('booking', test.rq14n('jeep'), 'authorized_through', '2026-03-28')) is not null as rq14_x \gset
select app.insurer_calls_sweep('2026-03-23 17:05-04');
select string_agg(right(source_ref, 10), ',' order by source_ref) as rq14_ends from agent_escalations where source_ref like 'end:' || (select id from test.rq14b where k = 'jeep') || ':%' \gset
rollback;
select test.eq('REQ-1496: a last day counted from typed days is not told to the renter, the day that was said is', :'rq14_counted' || '/' || :'rq14_ends', '2/2026-03-27,2026-03-28');
select test.rq14call('ACrq14d', '+18665550103', '2026-03-24 11:00-04', array['us:For 7015550164.', 'them:Mhmm.']) as rq14_d \gset
select app.insurer_calls_sweep('2026-03-24 11:20-04');
update agent_escalations set status = 'done', finished_at = now() where source_ref = :'rq14_d';
select app.insurer_calls_sweep('2026-03-24 11:40-04');
select test.eq('REQ-1495: a call that named a claim and was not recorded goes to a person', (select status || '/' || (select count(*) from tasks where dedupe_key = 'insurer_call:' || :'rq14_d' and status = 'open') from insurer_call_reads where activity_id = :'rq14_d'), 'check/1');
select test.rq14call('ACrq14e', '+18665550103', '2026-03-25 11:00-04', array['us:7015550163 and 7015550164.', 'them:Both are closed.']) as rq14_e \gset
insert into insurer_call_reads (activity_id) values (:'rq14_e');
select app.insurer_call_record(test.id('rq6_cs'), jsonb_build_object('call', :'rq14_e', 'claims', jsonb_build_array(jsonb_build_object('booking', test.rq14n('open'), 'note', 'Settled.', 'settled', true), jsonb_build_object('booking', test.rq14n('sent'), 'note', 'Settled.', 'settled', true))));
select test.eq('REQ-1495: a later call closes what the earlier ones left open', (select string_agg(status, ',') from tasks where dedupe_key in ('insurer_call:' || :'rq14_a', 'insurer_call:' || :'rq14_d')), 'done,done');
update agent_roles set user_id = test.id('rq6_fin') where role = 'sales';
insert into api_keys (user_id, name, prefix, key_hash, scopes) values (test.id('rq6_fin'), 'rq14', 'cc_live_rq14', repeat('e', 64), '{admin:write}');
select test.eq('REQ-1495: only the customer service agent records a call', app.agent_guard(repeat('e', 64), 'insurer_call_record', true), 'Only the customer service agent records a call with an insurer.');
delete from api_keys where key_hash = repeat('e', 64);
-- REQ-1545 (7979): an insurer's email is read like a call; only the words they wrote this time count
insert into inbound_emails (message_id, from_address, from_name, to_address, subject, body, received_at, booking_id, insurer_id, sender_signed)
select 'rq15' || k, 'claims.rq6@example.test', 'Rq6 Adjuster', 'rent@example.test', s, t, a::timestamptz, (select id from test.rq14b where k = bk), (test.rq6v('ins') #>> '{}')::uuid, true
  from (values ('a', 'Claim update', E'Hello,\nWe can cover the rental until March 30. The daily rate is $41.50 a day plus $4 VLF.\n\nOn Mar 24, 2026 at 9:00 AM we wrote:\n> Could you do $62 a day until April 15?', '2026-03-26 10:00-04', 'open'),
               ('b', 'Automatic reply: claim', 'I am away. Your coverage question is important.', '2026-03-26 10:01-04', 'open'),
               ('c', 'Thank you', 'Thank you, received.', '2026-03-26 10:02-04', 'open')) v(k, s, t, a, bk);
update inbound_emails set booking_id = (select id from test.rq14b where k = 'open'), insurer_id = (test.rq6v('ins') #>> '{}')::uuid where message_id like 'rq15%';
select id as rq15_a from inbound_emails where message_id = 'rq15a' \gset
select app.insurer_emails_sweep('2026-03-26 10:10-04'); select app.insurer_emails_sweep('2026-03-26 10:20-04');
select test.eq('REQ-1545: an email about the rental goes to the agent once; an automatic reply and a thank you do not',
  (select count(*) || '/' || bool_and(r.email_id = :'rq15_a' and r.heard = array[test.rq14n('open')] and e.role = 'cs' and e.detail not like '%$62%') from insurer_call_reads r join agent_escalations e on e.id = r.agent_item where r.email_id is not null), '1/true');
create function test.rq15said(p text) returns text language plpgsql as $$ declare v text; begin
  begin insert into inbound_emails (message_id, from_address, subject, body, received_at) values ('rq15said', 'blindspotcarrental@example.test', 'Re: claim 7015550163', p, '2026-03-26 12:30-04');
    update inbound_emails set booking_id = (select id from test.rq14b where k = 'open') where message_id = 'rq15said';
    select app.insurer_we_objected(b, '2026-03-26 12:00-04')::text into v from bookings b where b.booking_number = test.rq14n('open');
    raise exception 'undo'; exception when others then if sqlerrm <> 'undo' then v := sqlerrm; end if; end; return v; end $$;
select test.eq('REQ-1545: our refusal is a refusal of the money, not of anything else', concat_ws(',', test.rq15said('We cannot find the police report, could you send it?'), test.rq15said('Those figures do not work for us.'),
  test.rq15said('We won''t accept that rate.'), test.rq15said('A minimum of 3 days was noted.'), test.rq15said('$41.50 is not acceptable.')), 'false,true,true,false,true');
create function test.rq15try(p jsonb) returns text language plpgsql as $$ declare v text; begin
  begin select e ->> 'result' into v from jsonb_array_elements(app.insurer_call_record(test.id('rq6_cs'), jsonb_build_object('email', (select id from inbound_emails where message_id = 'rq15a'), 'claims', jsonb_build_array(p || jsonb_build_object('booking', test.rq14n('open'))))) -> 'claims') e;
    v := v || (select format(' %s %s', k.insurer_authorized_daily_rate_cents, app.insurer_covered_to(k)) from bookings k where k.booking_number = test.rq14n('open'));
    raise exception 'undo'; exception when others then if sqlerrm <> 'undo' then v := sqlerrm; end if; end; return v; end $$;
select test.eq('REQ-1545: what they wrote is saved; what they quote from us is not theirs', concat_ws(', ',
  test.rq15try('{"daily_rate_cents": 4150, "through": "2026-03-30", "quotes": {"rate": "The daily rate is $41.50 a day", "through": "We can cover the rental until March 30."}}'),
  left(test.rq15try('{"daily_rate_cents": 6200, "quotes": {"rate": "Could you do $62 a day"}}'), 8)), 'updated 4150 2026-03-30, to check');
begin;
update inbound_emails set sender_signed = false where message_id = 'rq15a';
select left(test.rq15try('{"daily_rate_cents": 4150, "quotes": {"rate": "The daily rate is $41.50 a day"}}'), 8) as rq15_forged \gset
rollback;
select test.eq('REQ-1545: an email whose sender is not proven saves nothing by itself', :'rq15_forged', 'to check');
begin;
insert into inbound_emails (message_id, from_address, to_address, subject, body, received_at, booking_id) select 'rq15o', 'blindspotcarrental@example.test', 'claims.rq6@example.test', 'Re: Claim update', 'Hello, we can not rent at $41.50. It is too low.', '2026-03-26 11:00-04', id from test.rq14b where k = 'open';
update inbound_emails set booking_id = (select id from test.rq14b where k = 'open') where message_id = 'rq15o';
select app.insurer_call_record(test.id('rq6_cs'), jsonb_build_object('email', :'rq15_a', 'claims', jsonb_build_array(jsonb_build_object('booking', test.rq14n('open'), 'daily_rate_cents', 4150, 'through', '2026-03-30',
  'quotes', '{"rate": "The daily rate is $41.50 a day", "through": "We can cover the rental until March 30."}'::jsonb)))) is not null as rq15_x \gset
select concat_ws('/', b.insurer_authorized_daily_rate_cents, app.insurer_covered_to(b), (select count(*) from tasks where dedupe_key = 'insurer_call:' || :'rq15_a' and detail like '%$41.50 a day%')) as rq15_refused from bookings b where b.booking_number = test.rq14n('open') \gset
rollback;
select test.eq('REQ-1545: a rate we refused since is not saved and waits on one To do; the last day is saved', :'rq15_refused', '6000/2026-03-30/1');

-- REQ-1545: nothing that names another car goes to the insurer until they were told the car driven
select test.eq('REQ-1545: one car under two names is one car; another model or year is not', concat_ws(',', app.cars_same('2021 Mercedes GLB 250', '2021 Mercedes-Benz GLB GLB250'), app.cars_same('Range Rover Velar or similar', '2024 Land Rover Range Rover Velar'),
  app.cars_same('2023 Audi Q7', '2023 Mitsubishi Outlander'), app.cars_same('2020 Mercedes-Benz C-Class', '2020 Mercedes-Benz CLA-Class CLA250'), app.cars_same('2025 Volkswagen Jetta', '2024 Volkswagen Jetta'), app.cars_same('Range Rover', '2024 Land Rover Range Rover Sport'), app.cars_same('Toyota Corolla', '2024 Toyota Corolla Cross'),
  app.cars_same('BMW 3', 'BMW M3'), app.cars_same('Audi', '2023 Audi Q7'), app.cars_same('2023 Audi Q7 Premium Plus', 'Audi Q7')), 't,t,f,f,f,f,f,f,f,t');
begin;
update bookings set insurer_authorized_vehicle = '2023 Audi Q7 or similar' where booking_number = test.rq14n('jeep');
select array_to_string(array(select jsonb_array_elements_text(app.insurer_car_check(id) -> 'driven')), ', ') as rq15_car from test.rq14b where k = 'jeep' \gset
update bookings set insurer_authorized_vehicle = '2022 BMW X5' where booking_number = test.rq14n('open');
select app.insurer_cars_sweep('2026-03-24 12:00-04'), app.insurer_cars_sweep('2026-03-24 12:10-04');
create function test.rq15err(p text) returns text language plpgsql as $$ begin execute p; return 'ok'; exception when others then return left(sqlerrm, 33); end $$;
select concat_ws('/', test.rq15err(format($$select app.insurer_invoice_send(test.id('rq6_fin'), '{"booking": "%s", "email": false}')$$, test.rq14n('jeep'))),
  test.rq15err(format($$select app.insurer_invoice_send(test.id('rq6_fin'), '{"booking": "%s", "kind": "estimate"}')$$, test.rq14n('jeep'))),
  test.rq15err(format($$select app.booking_email_send(test.id('rq6_admin'), '{"booking": "%s", "to": "adjuster", "subject": "Invoice", "body": "For the Q7."}')$$, test.rq14n('jeep'))),
  test.rq15err(format($$select public.server_insurer_fax_prepare(test.id('rq6_fin'), '%s')$$, test.rq14n('jeep'))), test.rq15err(format($$select app.send_insurer_invoice_email(test.id('rq6_fin'), '%s')$$, (select id from insurer_invoices where booking_id = (select id from test.rq14b where k = 'jeep') limit 1))),
  test.rq15err(format($$select app.insurer_email_car_assert('%s', 'You approved the Audi Q7, the renter drove a %s')$$, (select id from test.rq14b where k = 'jeep'), regexp_replace(:'rq15_car', '^\d{4} ', '')))) as rq15_stop \gset
select concat_ws('/', left(test.rq15err(format($$select app.insurer_rental_update(test.id('rq6_admin'), '{"booking": "%s", "car_told": "2023 Audi Q7", "car_told_how": "They said to bill it as the Q7"}')$$, test.rq14n('jeep'))), 9),
  test.rq15err(format($$select app.insurer_rental_update(test.id('rq6_cs'), %L)$$, jsonb_build_object('booking', test.rq14n('jeep'), 'car_told', :'rq15_car', 'car_told_how', 'Email to the adjuster')))) as rq15_no \gset
select count(*) as rq15_todo from tasks where task_type = 'insurer_car_differs' and status = 'open' and detail like '%' || test.rq14n('jeep') || ': the insurer has the 2023 Audi Q7%' and detail like '%' || test.rq14n('open') || ': the insurer has the 2022 BMW X5%' \gset
select app.insurer_rental_update(test.id('rq6_admin'), jsonb_build_object('booking', test.rq14n('jeep'), 'car_told', :'rq15_car', 'car_told_on', app.local_date((select b.pickup_at from test.rq14b o join bookings b on b.id = o.id where o.k = 'jeep')), 'car_told_how', 'Email to the adjuster')) is not null as rq15_x \gset
select app.insurer_cars_sweep('2026-03-24 12:20-04');
select concat_ws('/', test.rq15err(format($$select app.insurer_invoice_send(test.id('rq6_fin'), '{"booking": "%s", "email": false}')$$, test.rq14n('jeep'))),
  (select count(*) from tasks where task_type = 'insurer_car_differs' and status = 'open' and detail like '%' || test.rq14n('jeep') || '%')) as rq15_go \gset
rollback;
select test.eq('REQ-1545: invoice, estimate, adjuster email, fax and the older email button with another car are refused; an email that says which car was driven is not', :'rq15_stop', repeat('The insurer''s paperwork names the/', 5) || 'ok');
select test.eq('REQ-1545: an order to bill another car is no answer, and an agent cannot record one; one To do', :'rq15_no' || '/' || :'rq15_todo', 'car_told:/A person records what the insurer/1');
select test.eq('REQ-1545: once the insurer was told the car driven it goes, and it leaves the To do', :'rq15_go', 'ok/0');
-- REQ-1549: on hold, nothing goes to the insurer, whatever car it names; only an Admin lifts it
begin;
create function test.rq49err(p text) returns text language plpgsql as $$ begin execute p; return 'ok'; exception when others then return left(sqlerrm, 7); end $$;
create function test.rq49sends() returns text language sql as $$ select concat_ws('/',
  test.rq49err(format($q$select app.insurer_invoice_send(test.id('rq6_fin'), '{"booking": "%s", "email": false}')$q$, test.rq14n('jeep'))),
  test.rq49err(format($q$select app.insurer_invoice_send(test.id('rq6_fin'), '{"booking": "%s", "kind": "estimate"}')$q$, test.rq14n('jeep'))),
  test.rq49err(format($q$select app.booking_email_send(test.id('rq6_admin'), '{"booking": "%s", "to": "adjuster", "subject": "Your claim", "body": "Any news on this claim?"}')$q$, test.rq14n('jeep'))),
  test.rq49err(format($q$select public.server_insurer_fax_prepare(test.id('rq6_fin'), '%s')$q$, test.rq14n('jeep'))),
  test.rq49err(format($q$select app.send_insurer_invoice_email(test.id('rq6_fin'), '%s')$q$, (select id from insurer_invoices where booking_id = (select id from test.rq14b where k = 'jeep') limit 1))),
  test.rq49err(format($q$select app.admin_do_0030(test.id('rq6_admin'), 'insurer_invoice_send', '{"id": "%s"}')$q$, (select id from insurer_invoices where booking_id = (select id from test.rq14b where k = 'jeep') limit 1)))) $$;
select count(*) as rq49_n from tasks \gset
select app.insurer_rental_update(test.id('rq6_cs'), jsonb_build_object('booking', test.rq14n('jeep'), 'hold', 'The car is not confirmed.')) is not null as rq49_x \gset
select test.rq49sends() as rq49_held, (app.insurer_rental_json(test.id('rq6_admin'), jsonb_build_object('booking', test.rq14n('jeep'))) #>> '{hold,reason}') as rq49_why, (select count(*) from tasks) - :rq49_n as rq49_todos \gset
select test.rq49err(format($$select app.insurer_rental_update(test.id('rq6_cs'), '{"booking": "%s", "hold": ""}')$$, test.rq14n('jeep'))) as rq49_cs \gset
select set_config('app.via', 'via Claude: an Admin', true);
select test.rq49err(format($$select app.insurer_rental_update(test.id('rq6_admin'), '{"booking": "%s", "hold": ""}')$$, test.rq14n('jeep'))) as rq49_via \gset
select set_config('app.via', '', true);
-- through a real key, as the connector sends it: refused in the preview and in the confirm, and a reason still goes on
select app.api_key_create(test.id('rq6_admin'), test.id('rq6_admin'), 'Hold', array['admin:read', 'admin:write'], encode(sha256('cc_live_rq49'), 'hex'), 'cc_live_rq49') is not null as rq49_x \gset
create function test.rq49key(p_hold text) returns text language sql as $$ select (x ->> 'ok') || coalesce(': ' || (x ->> 'error'), '') from app.api_call(encode(sha256('cc_live_rq49'), 'hex'), 'insurer_rental_update', jsonb_build_object('booking', test.rq14n('jeep'), 'hold', p_hold), 'test') x $$;
-- a confirm of a lift previewed before 8000
with pv as (insert into api_previews (key_id, user_id, tool, args) select k.id, k.user_id, 'insurer_rental_update', jsonb_build_object('booking', test.rq14n('jeep'), 'hold', '') from api_keys k where k.prefix = 'cc_live_rq49' returning id)
select id as rq49_pv from pv \gset
select app.api_call(encode(sha256('cc_live_rq49'), 'hex'), 'insurer_rental_update', jsonb_build_object('booking', test.rq14n('jeep'), 'hold', '', 'confirm', true, 'preview_id', :'rq49_pv'), 'test') ->> 'error' as rq49_confirm \gset
select test.rq49key('') || '/' || test.rq49key(null) || '/' || test.rq49key('Still not confirmed.') || '/' || (select count(*) from insurer_holds) as rq49_key \gset
select
  test.rq49err(format($$select app.insurer_rental_update(test.id('rq6_admin'), '{"booking": "%s", "hold": ""}')$$, test.rq14n('jeep'))) as rq49_admin \gset
select split_part(test.rq49sends(), '/', 1) || '/' || (select count(*) from insurer_holds) as rq49_after \gset
rollback;
select test.eq('REQ-1549: on hold, the invoice, estimate, adjuster email, fax, older email button and Mark sent are refused; no To do', :'rq49_held' || '/' || :'rq49_why' || '/' || :'rq49_todos', repeat('On hold/', 6) || 'The car is not confirmed./0');
select test.eq('REQ-1549: an Admin''s connector key cannot lift it, and can put it on', :'rq49_confirm' || '/' || :'rq49_key', 'An Admin lifts a hold, on the rental''s page/' || repeat('false: An Admin lifts a hold, on the rental''s page/', 2) || 'true/1');
select test.eq('REQ-1549: customer service and the site''s assistant cannot lift it, an Admin can, and then it goes', :'rq49_cs' || '/' || :'rq49_via' || '/' || :'rq49_admin' || '/' || :'rq49_after', 'An Admi/An Admi/ok/ok/0');
update agent_roles r set enabled = x.enabled, user_id = x.user_id from rq14_roles x where x.role = r.role;

-- leave nothing for the files that run after this one: its insurers would claim every @example.test sender, and its calls
-- would crowd the caller pop-up, which lists only the newest
update insurers set is_active = false where name like 'Rq6%';
update phone_activity set started_at = started_at - interval '3 days', ended_at = coalesce(ended_at, started_at) - interval '3 days'
 where kind = 'call' and started_at > now() - interval '1 day';
-- REQ-1514: the agents' round has its own time limit (PostgREST gives the call the limit its function names), not the 8 seconds of the site's role
select test.ok('the agents'' round may take 30 seconds', (select 'statement_timeout=30s' = any (proconfig) from pg_proc where oid = 'public.server_agent_op(text, text, jsonb, text)'::regprocedure));

-- ================================================================ REQ-1490 (8040): a new deposit adds no licence fee line
create temp table rq1490 as select vlf_daily_cents v from program_settings where id = (app.settings()).id;
update program_settings set vlf_daily_cents = 500 where id = (app.settings()).id;
insert into test.rq6 select 'dep', app.insurer_rental_create(test.id('rq6_cs'), test.rq6new('{"claim_number": "RQ6-DEP", "car": {"year": 2024, "make": "Honda", "model": "Fit"}, "daily_rate_cents": 5000}'));
create function test.rq6lines() returns text language sql as $$
  select (test.rq6b('dep')).total_due_at_booking_cents || ': ' || string_agg(charge_type || ' ' || amount_cents, ', ' order by charge_type::text, amount_cents) from booking_line_items
   where booking_id = (test.rq6b('dep')).id and voided_at is null $$;
select test.rq6lines() as rq6_before \gset
select app.booking_staff_edit(test.id('rq6_admin'), jsonb_build_object('booking', test.rq6v('dep') ->> 'booking_number', 'changes', '{"deposit_cents": 30000}'::jsonb, 'reason', 'Said on the phone'));
select test.eq('REQ-1490: the deposit is changed', (test.rq6b('dep')).deposit_cents, 30000::bigint);
select test.eq('REQ-1490: every other line and the total stay', test.rq6lines(), :'rq6_before');
update program_settings set vlf_daily_cents = (select v from rq1490) where id = (app.settings()).id;
