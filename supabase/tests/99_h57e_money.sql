-- 5350 (REQ-127, REQ-038, REQ-037): the e-Transfer request, the match of the bank's e-Transfer emails and Interac texts,
-- and the dispute pack. Fixtures "h57"; example.test only.
select test.suite('99 h57e e-Transfer requests, matches and the dispute pack');

select test.mk_user('h57_admin', 'admin');
select test.mk_user('h57_fin', 'va', 'finance');
select test.mk_user('h57_sales', 'va', 'sales');
update staff_profiles set single_limit_cents = 100000000 where user_id = test.id('h57_fin');

create table test.h57 (k text primary key, v jsonb);
grant select on test.h57 to authenticated, service_role;
create function test.h57v(p text) returns jsonb language sql stable as $$ select v from test.h57 where k = p $$;
create function test.h57b(p text) returns bookings language sql stable security definer as $$
  select * from public.bookings where id = coalesce((test.h57v(p) ->> 'booking_id')::uuid, (test.h57v(p) ->> 'id')::uuid) $$;
create function test.h57u(p text) returns uuid language sql stable security definer as $$
  select r.user_id from public.renters r where r.id = (test.h57b(p)).renter_id $$;
create function test.h57_owed(p text) returns bigint language sql stable as $$ select (app.etransfer_owed((test.h57b(p)).id) ->> 'total_cents')::bigint $$;

do $$
begin
  insert into test.h57 select 'car1', app.vehicle_add(test.id('h57_admin'), jsonb_build_object('supply_type', 'company', 'vin', '1XFCXCF0000057001',
    'plate', 'HFE001', 'year', 2024, 'make', 'Kia', 'model', 'K5', 'rates', jsonb_build_object('daily', 10000, 'weekend', 10000, 'weekly', 70000, 'monthly', 300000, 'deposit', 30000)));
end $$;
create function test.h57_offer(p_key text, p_name text, p_email text, p_from interval, p_len interval default '3 days') returns void language plpgsql as $$
declare v_driver uuid; k text;
begin
  insert into test.h57 select p_key, app.door(test.id('h57_admin'), 'aal2', 'ops_do', 'offer_create', jsonb_build_object(
    'vehicle_id', (test.h57v('car1') ->> 'vehicle_id')::uuid, 'pickup_at', date_trunc('hour', now()) + p_from, 'return_at', date_trunc('hour', now()) + p_from + p_len,
    'renter', jsonb_build_object('full_name', p_name, 'email', p_email, 'mobile', '(289) 555-07' || (10 + length(p_key))::text, 'date_of_birth', (now() - interval '30 years')::date),
    'coverage_option', 1, 'channels', jsonb_build_object('email', false, 'text', false)));
  v_driver := (select bd.driver_id from booking_drivers bd where bd.booking_id = (test.h57b(p_key)).id and bd.role = 'renter');
  foreach k in array array['licence_front', 'licence_back', 'selfie'] loop
    perform app.register_verification_upload((test.h57b(p_key)).id, test.h57u(p_key), k, v_driver, 'renters/h57/' || p_key || '-' || k || '-' || gen_random_uuid() || '.jpg', repeat('e', 64), 'image/jpeg', null, 'identity');
  end loop;
  perform public.renter_save_details(test.h57u(p_key), jsonb_build_object('licence_number', 'N1234-12345-12345', 'licence_issuer', 'ON', 'licence_class', 'G',
    'licence_expiry', (now() + interval '3 years')::date), (test.h57b(p_key)).id);
  perform public.renter_approve_offer((test.h57b(p_key)).id, (test.h57b(p_key)).current_offer_version, test.h57u(p_key));
end $$;

select test.h57_offer('b1', 'Nora Fieldstone', 'nora.h57a@example.test', interval '6 days');
-- four days: on some dates (Dec 26) three days cost b2 the same as b1, and its text was taken for the text of b1's e-Transfer
select test.h57_offer('b2', 'Omar Quillfeather', 'omar.h57b@example.test', interval '12 days', interval '4 days');
select test.h57_offer('b3', 'Pia Lindqvist', 'pia.h57c@example.test', interval '18 days');
select test.h57_offer('b4', 'Rui Tamborlane', 'rui.h57d@example.test', interval '24 days');

-- ================================================================ 1. REQ-127: the request (card payments on: the renter chose it)
insert into test.h57 select 'q1', public.server_renter_etransfer_request((test.h57b('b1')).id, test.h57u('b1'));
select test.eq('the request is emailed with the exact amount owed by e-Transfer (card on: the rental and fees)',
  (test.h57v('q1') ->> 'sent') || '/' || ((test.h57v('q1') ->> 'total_cents')::bigint = test.h57_owed('b1'))::text || '/' || ((test.h57v('q1') ->> 'total_cents')::bigint > 0)::text, 'true/true/true');
select test.eq('one renter_etransfer_request event, with the booking number as the message and the e-Transfer email',
  (select count(*) || '/' || max(e.payload ->> 'etransfer_message') || '/' || (max(e.payload ->> 'e_transfer_email') like '%@%')::text
     from app_events e where e.code = 'renter_etransfer_request' and e.entity_id = (test.h57b('b1')).id), '1/' || (test.h57b('b1')).booking_number || '/true');
insert into test.h57 select 'q1b', public.server_renter_etransfer_request((test.h57b('b1')).id, test.h57u('b1'));
select test.eq('the same amounts are never emailed twice', (test.h57v('q1b') ->> 'sent') || '/' || (select count(*) from app_events where code = 'renter_etransfer_request' and entity_id = (test.h57b('b1')).id)::text, 'false/1');
select test.throws('another renter cannot ask for it', $$select public.server_renter_etransfer_request((test.h57b('b1')).id, test.h57u('b2'))$$, 'Booking not found');
select test.ok('the renter''s e-Transfer box shows the open request', app.renter_etransfer_state((test.h57b('b1')).id, test.h57u('b1')) -> 'request' ->> 'total_cents' is not null);
select test.ok('the booking waits for it: held unpaid at least 24 hours from the request',
  app.unpaid_hold_until(test.h57b('b1')) >= (select q.sent_at + interval '23 hours' from etransfer_requests q where q.booking_id = (test.h57b('b1')).id and q.status = 'open'));

-- ================================================================ 2. REQ-038: the bank email names the booking: matched, Finance confirms in one tap
insert into test.h57 select 'r1', public.server_etransfer_receive(jsonb_build_object('source', 'bank_email', 'ref', '<h57-1@example.test>', 'sender_name', 'NORA FIELDSTONE',
  'amount_cents', test.h57_owed('b1'), 'memo', 'booking ' || lower((test.h57b('b1')).booking_number), 'bank_reference', 'CAH57REF0001', 'verified', true));
select test.eq('matched by the booking number in the message, into a Check e-Transfer with no person behind it',
  (test.h57v('r1') ->> 'status') || '/' || (test.h57v('r1') ->> 'booking_number') || '/' || (test.h57v('r1') ->> 'covers')
  || '/' || (select (reported_by is null)::text || ':' || (receipt_id is not null)::text from etransfer_reports where report_number = test.h57v('r1') ->> 'report_number'),
  'matched/' || (test.h57b('b1')).booking_number || '/rental/true:true');
select test.eq('nothing is recorded yet: still waiting for payment', (test.h57b('b1')).status::text || '/' || (select count(*) from manual_payments where booking_id = (test.h57b('b1')).id)::text, 'pending_payment/0');
select test.eq('Finance has the one Check e-Transfer To do (REQ-1377: no twin for an Admin) and the notice',
  (select count(*) from tasks where task_type = 'etransfer_check' and booking_id = (test.h57b('b1')).id and status = 'open')::text || '/'
  || (select count(*) from app_events where code = 'staff_etransfer_reported' and entity_id = (test.h57b('b1')).id)::text, '1/1');
insert into test.h57 select 'r1dup', public.server_etransfer_receive(jsonb_build_object('source', 'bank_email', 'ref', '<h57-1@example.test>', 'amount_cents', 100));
select test.eq('the same email again is taken once', test.h57v('r1dup') ->> 'duplicate', 'true');
select test.eq('Finance may decide a report no person made', (app.door(test.id('h57_fin'), 'aal2', 'ops_read', 'etransfer_reports', jsonb_build_object('booking', (test.h57b('b1')).id)) ->> 'may_decide'), 'true');
insert into test.h57 select 'd1', app.door(test.id('h57_fin'), 'aal2', 'ops_do', 'etransfer_decide', jsonb_build_object('report', test.h57v('r1') ->> 'report_number', 'decision', 'confirm', 'reference', 'CAH57REF0001'));
select test.eq('one tap: recorded, the booking confirmed, the request paid, the receipt recorded',
  (test.h57b('b1')).status::text || '/' || (select status from etransfer_requests where booking_id = (test.h57b('b1')).id order by sent_at desc limit 1)
  || '/' || (select status from etransfer_receipts where receipt_number = test.h57v('r1') ->> 'receipt_number'), 'confirmed/paid/recorded');
select test.ok('the renter is told it was received', exists (select 1 from app_events where code = 'renter_etransfer_confirmed' and entity_id = (test.h57b('b1')).id));

-- 7795: the text of another person's e-Transfer of the same amount is not a copy of this one; its own text is
insert into test.h57 select 'tw1', public.server_etransfer_receive(jsonb_build_object('source', 'quo_sms', 'ref', 'quo-h57-tw1', 'sender_name', 'IVO MARCHBANK',
  'amount_cents', r.amount_cents)) from etransfer_receipts r where r.receipt_number = test.h57v('r1') ->> 'receipt_number';
insert into test.h57 select 'tw2', public.server_etransfer_receive(jsonb_build_object('source', 'quo_sms', 'ref', 'quo-h57-tw2', 'sender_name', 'NORA FIELDSTONE',
  'amount_cents', r.amount_cents)) from etransfer_receipts r where r.receipt_number = test.h57v('r1') ->> 'receipt_number';
select test.eq('another sender''s text waits for a person, the same sender''s is the copy', (test.h57v('tw1') ->> 'status') || '/' || (test.h57v('tw2') ->> 'status'), 'unmatched/ignored');
select app.etransfer_settle(r.id, r.booking_id, r.recorded_payment_ids, r.match_how) from etransfer_receipts r where r.receipt_number = test.h57v('r1') ->> 'receipt_number';
select test.eq('an email settled after it leaves another sender''s text open', (select status from etransfer_receipts where receipt_number = test.h57v('tw1') ->> 'receipt_number'), 'unmatched');
select test.eq('two people: no word in common; a missing name is not another person', app.etransfer_other_sender('Ivo Marchbank', 'NORA FIELDSTONE')::text || '/' || app.etransfer_other_sender('N FIELDSTONE', 'Nora Fieldstone')::text
  || '/' || app.etransfer_other_sender(null, 'Nora Fieldstone')::text, 'true/false/false');

-- ================================================================ 3. no booking number: the one open request of that amount from that renter
insert into test.h57 select 'q2', public.server_renter_etransfer_request((test.h57b('b2')).id, test.h57u('b2'));
insert into test.h57 select 'r2', public.server_etransfer_receive(jsonb_build_object('source', 'quo_sms', 'ref', 'quo-h57-2', 'sender_name', 'OMAR QUILLFEATHER',
  'amount_cents', (test.h57v('q2') ->> 'total_cents')::bigint, 'memo', 'car'));
select test.eq('an Interac text to the Quo line is matched by the request''s amount and the renter''s name',
  (test.h57v('r2') ->> 'status') || '/' || (test.h57v('r2') ->> 'booking_number'), 'matched/' || (test.h57b('b2')).booking_number);
select test.eq('the name match needs the full name: a shared first name or an initial is not enough',
  app.etransfer_names_match('Omar Q', 'Omar Quillfeather')::text || '/' || app.etransfer_names_match('Omar', 'Omar Quillfeather')::text
  || '/' || app.etransfer_names_match('OMAR QUILLFEATHER', 'Omar J Quillfeather')::text, 'false/false/true');
select test.ok('the To do says an Interac text is unverified',
  exists (select 1 from tasks where task_type = 'etransfer_check' and booking_id = (test.h57b('b2')).id and detail like '%unverified%'));
-- Finance sends it back: the receipt is open to match again, with its To do
select app.door(test.id('h57_fin'), 'aal2', 'ops_do', 'etransfer_decide', jsonb_build_object('report', test.h57v('r2') ->> 'report_number', 'decision', 'decline', 'reason', 'Not in the bank account'));
select test.eq('sent back: unmatched again, a Match e-Transfer To do',
  (select status from etransfer_receipts where receipt_number = test.h57v('r2') ->> 'receipt_number') || '/'
  || (select count(*) from tasks where task_type = 'etransfer_match' and related_id = (test.h57v('r2') ->> 'id')::uuid and status = 'open')::text, 'unmatched/1');

-- ================================================================ 4. no match: Finance's To do and notice; Finance matches or ignores
insert into test.h57 select 'r3', public.server_etransfer_receive(jsonb_build_object('source', 'bank_email', 'ref', '<h57-3@example.test>', 'sender_name', 'Someone Else',
  'amount_cents', 12345, 'memo', 'thanks'));
select test.eq('no booking found: unmatched, one To do for Finance, the notice',
  (test.h57v('r3') ->> 'status') || '/' || (select count(*) from tasks where task_type = 'etransfer_match' and related_id = (test.h57v('r3') ->> 'id')::uuid and status = 'open')::text
  || '/' || (select count(*) from app_events where code = 'staff_etransfer_unmatched' and entity_id = (test.h57v('r3') ->> 'id')::uuid)::text, 'unmatched/1/1');
select test.throws('Sales cannot match an e-Transfer', $$select app.door(test.id('h57_sales'), 'aal2', 'ops_do', 'etransfer_receipt_decide',
  jsonb_build_object('receipt', test.h57v('r3') ->> 'receipt_number', 'decision', 'match', 'booking', (test.h57b('b3')).booking_number))$$, 'Only Finance');
insert into test.h57 select 'm3', app.door(test.id('h57_fin'), 'aal2', 'ops_do', 'etransfer_receipt_decide',
  jsonb_build_object('receipt', test.h57v('r3') ->> 'receipt_number', 'decision', 'match', 'booking', (test.h57b('b3')).booking_number));
select test.eq('Finance matches it: a Check e-Transfer on that booking, the match To dos closed',
  (test.h57v('m3') ->> 'status') || '/' || (test.h57v('m3') ->> 'booking_number') || '/'
  || (select count(*) from tasks where task_type = 'etransfer_match' and related_id = (test.h57v('r3') ->> 'id')::uuid and status = 'open')::text, 'matched/' || (test.h57b('b3')).booking_number || '/0');
select test.eq('a receipt is matched once', (select count(*) from etransfer_receipts where id = (test.h57v('r3') ->> 'id')::uuid and status = 'matched'), 1::bigint);
-- review fix 1: receipts joined to an open report. The same transfer (same amount and sender) is recorded with it; another
-- amount goes back to be matched; on Not received every joined receipt goes back
insert into test.h57 select 'r5', public.server_etransfer_receive(jsonb_build_object('source', 'quo_sms', 'ref', 'quo-h57-5', 'sender_name', 'Someone Else',
  'amount_cents', 12345, 'memo', (test.h57b('b3')).booking_number));
insert into test.h57 select 'r6', public.server_etransfer_receive(jsonb_build_object('source', 'bank_email', 'ref', '<h57-6@example.test>', 'sender_name', 'Other Person',
  'amount_cents', 500, 'memo', (test.h57b('b3')).booking_number));
select test.eq('both join the open report; the one from someone else says the sender is not the renter',
  (test.h57v('r5') ->> 'joined') || '/' || (test.h57v('r6') ->> 'joined') || '/'
  || ((select match_how from etransfer_receipts where id = (test.h57v('r6') ->> 'id')::uuid) like '%the sender name does not match the renter%')::text, 'true/true/true');
select app.door(test.id('h57_fin'), 'aal2', 'ops_do', 'etransfer_decide', jsonb_build_object('report', test.h57v('m3') ->> 'report_number', 'decision', 'confirm', 'reference', 'CAH57REF0003'));
select test.eq('on confirm: the report''s receipt and the same transfer recorded; the other amount open again with its To do',
  (select string_agg(status, ',' order by receipt_number) from etransfer_receipts where id in ((test.h57v('r3') ->> 'id')::uuid, (test.h57v('r5') ->> 'id')::uuid, (test.h57v('r6') ->> 'id')::uuid))
  || '/' || (select count(*) from tasks where task_type = 'etransfer_match' and related_id = (test.h57v('r6') ->> 'id')::uuid and status = 'open')::text, 'recorded,recorded,unmatched/1');
insert into test.h57 select 'r7', public.server_etransfer_receive(jsonb_build_object('source', 'bank_email', 'ref', '<h57-7@example.test>', 'sender_name', 'RUI TAMBORLANE',
  'amount_cents', 4000, 'memo', (test.h57b('b4')).booking_number));
insert into test.h57 select 'r8', public.server_etransfer_receive(jsonb_build_object('source', 'quo_sms', 'ref', 'quo-h57-8', 'sender_name', 'RUI TAMBORLANE',
  'amount_cents', 4000, 'memo', (test.h57b('b4')).booking_number));
select app.door(test.id('h57_fin'), 'aal2', 'ops_do', 'etransfer_decide', jsonb_build_object('report', test.h57v('r7') ->> 'report_number', 'decision', 'decline', 'reason', 'Not in the bank account'));
select test.eq('on Not received every receipt of the report is open again, each with its To do',
  (select string_agg(status, ',') from etransfer_receipts where id in ((test.h57v('r7') ->> 'id')::uuid, (test.h57v('r8') ->> 'id')::uuid))
  || '/' || (select count(distinct related_id) from tasks where task_type = 'etransfer_match' and related_id in ((test.h57v('r7') ->> 'id')::uuid, (test.h57v('r8') ->> 'id')::uuid) and status = 'open')::text,
  'unmatched,unmatched/2');
select test.throws('ignoring needs a reason', $$select app.door(test.id('h57_fin'), 'aal2', 'ops_do', 'etransfer_receipt_decide', jsonb_build_object('receipt', test.h57v('r2') ->> 'receipt_number', 'decision', 'ignore'))$$, 'Say why');
select app.door(test.id('h57_fin'), 'aal2', 'ops_do', 'etransfer_receipt_decide', jsonb_build_object('receipt', test.h57v('r2') ->> 'receipt_number', 'decision', 'ignore', 'reason', 'A refund from a supplier'));
select test.eq('ignored with the reason; no unmatched receipt is left without a To do (r6, r7 and r8 have theirs)',
  (select status from etransfer_receipts where id = (test.h57v('r2') ->> 'id')::uuid) || '/'
  || (select count(*) from etransfer_receipts r where r.status = 'unmatched' and not exists (select 1 from tasks t where t.id = any (r.todo_task_ids) and t.status = 'open'))::text, 'ignored/0');
-- REQ-1064 (6615): a notice set aside gets its reason corrected, or goes back on the list with a new Match To do
select app.door(test.id('h57_fin'), 'aal2', 'ops_do', 'etransfer_receipt_decide', jsonb_build_object('receipt', test.h57v('r2') ->> 'receipt_number', 'decision', 'ignore', 'reason', 'Paid for a booking: see CC-1'));
select test.eq('ignore again corrects the reason', (select ignore_reason from etransfer_receipts where id = (test.h57v('r2') ->> 'id')::uuid), 'Paid for a booking: see CC-1');
select test.throws('putting back needs a reason', $$select app.door(test.id('h57_fin'), 'aal2', 'ops_do', 'etransfer_receipt_decide', jsonb_build_object('receipt', test.h57v('r2') ->> 'receipt_number', 'decision', 'reopen'))$$, 'Say why');
select test.ok('the Set aside view lists it', app.money_in_unmatched(test.id('h57_fin'), '{"status":"set_aside"}') -> 'etransfers_set_aside' @> jsonb_build_array(jsonb_build_object('receipt_number', test.h57v('r2') ->> 'receipt_number')));
select app.door(test.id('h57_fin'), 'aal2', 'ops_do', 'etransfer_receipt_decide', jsonb_build_object('receipt', test.h57v('r2') ->> 'receipt_number', 'decision', 'reopen', 'reason', 'Set aside by mistake'));
select test.eq('put back: unmatched, no reason, an open Match To do',
  (select status || '/' || coalesce(ignore_reason, '-') from etransfer_receipts where id = (test.h57v('r2') ->> 'id')::uuid) || '/'
  || ((select count(*) from tasks t join etransfer_receipts r on t.id = any (r.todo_task_ids) where r.id = (test.h57v('r2') ->> 'id')::uuid and t.status = 'open') > 0)::text, 'unmatched/-/true');
select test.throws('only a notice set aside is put back', $$select app.door(test.id('h57_fin'), 'aal2', 'ops_do', 'etransfer_receipt_decide', jsonb_build_object('receipt', test.h57v('r2') ->> 'receipt_number', 'decision', 'reopen', 'reason', 'again please'))$$, 'not set aside');

-- ================================================================ 5. REQ-037: the dispute pack
insert into test.h57 select 'p1', app.door(test.id('h57_fin'), 'aal2', 'ops_do', 'dispute_pack_prepare',
  jsonb_build_object('booking', (test.h57b('b1')).booking_number, 'due_at', (now() + interval '9 days')::text));
select test.eq('prepared with its deadline, the Admins'' To do due then',
  ((test.h57v('p1') #>> '{pack,due_at}') is not null)::text || '/'
  || (select count(*) || ':' || bool_and(t.due_at is not null) from tasks t where t.task_type = 'dispute_pack_submit' and t.booking_id = (test.h57b('b1')).id and t.status = 'open'), 'true/1:true');
select test.eq('the checklist: the renter''s licence and selfie are there, no other ID yet',
  (select string_agg(c ->> 'key' || '=' || (c ->> 'done'), ',' order by c ->> 'key') from jsonb_array_elements(test.h57v('p1') -> 'checklist') c where c ->> 'key' in ('renter_licence', 'renter_selfie', 'other_ids')),
  'other_ids=false,renter_licence=true,renter_selfie=true');
select test.throws('an ID must be a photo stored under the booking', $$select app.door(test.id('h57_fin'), 'aal2', 'ops_do', 'dispute_pack_add_id',
  jsonb_build_object('booking', (test.h57b('b1')).id, 'whose', 'Partner: Jo Example', 'path', 'elsewhere/x.jpg', 'sha256', repeat('a', 64), 'mime', 'image/jpeg'))$$, 'Add a photo');
insert into test.h57 select 'p2', app.door(test.id('h57_fin'), 'aal2', 'ops_do', 'dispute_pack_add_id',
  jsonb_build_object('booking', (test.h57b('b1')).id, 'whose', 'Partner: Jo Example', 'path', 'dispute-ids/' || (test.h57b('b1')).id || '/' || gen_random_uuid() || '.jpg', 'sha256', repeat('a', 64), 'mime', 'image/jpeg'));
select test.eq('the partner''s ID is on the pack, kept on legal hold',
  (select c ->> 'done' from jsonb_array_elements(test.h57v('p2') -> 'checklist') c where c ->> 'key' = 'other_ids') || '/' || (test.h57v('p2') #>> '{other_ids,0,whose}')
  || '/' || (select legal_hold::text from documents where id = (test.h57v('p2') ->> 'document_id')::uuid), 'true/Partner: Jo Example/true');
select test.ok('the PDF''s evidence prints it beside the licence and selfie',
  exists (select 1 from jsonb_array_elements(public.server_dispute_evidence((test.h57v('p1') #>> '{pack,id}')::uuid) -> 'licence') l where l ->> 'kind' = 'other_id' and l ->> 'driver' = 'Partner: Jo Example')
  and exists (select 1 from jsonb_array_elements(public.server_dispute_evidence((test.h57v('p1') #>> '{pack,id}')::uuid) -> 'licence') l where l ->> 'kind' = 'selfie'));
select test.throws('Finance cannot mark it submitted (the owner does)', $$select app.door(test.id('h57_fin'), 'aal2', 'ops_do', 'dispute_pack_mark_submitted', jsonb_build_object('booking', (test.h57b('b1')).booking_number))$$, 'An Admin');
select test.throws('not before it is built', $$select app.door(test.id('h57_admin'), 'aal2', 'ops_do', 'dispute_pack_mark_submitted', jsonb_build_object('booking', (test.h57b('b1')).booking_number))$$, 'not built yet');
update dispute_packs set status = 'built', built_at = now(), document_id = (test.h57v('p2') ->> 'document_id')::uuid where booking_id = (test.h57b('b1')).id;
select test.eq('the deadline alert fires 5 days before for a pack with its own deadline',
  app.dispute_deadline_alerts(now() + interval '5 days'), 1);
insert into test.h57 select 'p3', app.door(test.id('h57_admin'), 'aal2', 'ops_do', 'dispute_pack_mark_submitted', jsonb_build_object('booking', (test.h57b('b1')).booking_number));
select test.eq('marked submitted, the To do closed',
  (test.h57v('p3') #>> '{pack,status}') || '/' || (select count(*) from tasks where task_type = 'dispute_pack_submit' and booking_id = (test.h57b('b1')).id and status = 'open')::text, 'submitted/0');

-- ================================================================ 6. the connector: reads, and a write previewed then confirmed
create function test.h57_h(p text) returns text language sql as $$ select encode(sha256(convert_to(p, 'UTF8')), 'hex') $$;
create temp table h57_ps as select id, api_access_enabled e, api_calls_per_minute n from program_settings;
update program_settings set api_access_enabled = true, api_calls_per_minute = 600 where id is not null;
select app.api_key_create(test.id('h57_admin'), test.id('h57_admin'), 'Laptop', array['admin:read', 'admin:write'], test.h57_h('cc_live_h57_full'), 'cc_live_h57_');
select test.eq('etransfer_receipts lists what arrived', (select jsonb_array_length(v #> '{result,receipts}') >= 3 from (select app.api_call(test.h57_h('cc_live_h57_full'), 'etransfer_receipts', '{}'::jsonb, 'test') v) x), true);
select test.eq('dispute_pack reads the pack', (select v #>> '{result,pack,status}' from (select app.api_call(test.h57_h('cc_live_h57_full'), 'dispute_pack', jsonb_build_object('booking', (test.h57b('b1')).booking_number), 'test') v) x), 'submitted');
insert into test.h57 select 'r4', public.server_etransfer_receive(jsonb_build_object('source', 'bank_email', 'ref', '<h57-4@example.test>', 'sender_name', 'Nobody Known', 'amount_cents', 999));
insert into test.h57 select 'c1', app.api_call(test.h57_h('cc_live_h57_full'), 'etransfer_receipt_match', jsonb_build_object('receipt', test.h57v('r4') ->> 'receipt_number', 'decision', 'ignore', 'reason', 'Owner moved own money'), 'test');
select test.eq('the preview changes nothing', (test.h57v('c1') #>> '{result,preview}') || '/' || (select status from etransfer_receipts where id = (test.h57v('r4') ->> 'id')::uuid), 'true/unmatched');
select test.eq('the confirm does it', (select v #>> '{result,result,status}' from (select app.api_call(test.h57_h('cc_live_h57_full'), 'etransfer_receipt_match',
  jsonb_build_object('receipt', test.h57v('r4') ->> 'receipt_number', 'decision', 'ignore', 'reason', 'Owner moved own money', 'confirm', true, 'preview_id', test.h57v('c1') #>> '{result,preview_id}'), 'test') v) x), 'ignored');
update program_settings p set api_access_enabled = s.e, api_calls_per_minute = s.n from h57_ps s where s.id = p.id;

-- ================================================================ 7. the notices build; privileges
select app.process_events(100000);
select test.eq('every new email was built, with no variable missing',
  (select string_agg(c, ',' order by c) from unnest(array['renter_etransfer_request', 'staff_etransfer_unmatched']) c
    where not exists (select 1 from notification_outbox o where o.code = c and o.missing_variables = '{}')
      and not exists (select 1 from staff_digest_items d where d.code = c)), null::text);
select test.eq('the browser roles cannot run the new functions or write the tables',
  has_function_privilege('authenticated', 'public.server_etransfer_receive(jsonb)', 'execute')::text
  || '/' || has_function_privilege('anon', 'public.server_renter_etransfer_request(uuid, uuid)', 'execute')::text
  || '/' || has_function_privilege('authenticated', 'app.etransfer_receipt_decide(uuid, jsonb)', 'execute')::text
  || '/' || has_table_privilege('authenticated', 'etransfer_receipts', 'insert')::text, 'false/false/false/false');
select test.eq('every function of 5350 runs with pg_temp last on its search_path',
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where ((n.nspname = 'app' and (p.proname like 'etransfer_%' or p.proname like 'dispute_pack_%' or p.proname in ('dispute_deadline_alerts', 'api_5350_run')) and p.proname not in ('dispute_pack_queue', 'dispute_pack_build_variant', 'dispute_pack_on_dispute'))
        or (n.nspname = 'public' and p.proname in ('server_etransfer_receive', 'server_renter_etransfer_request')))
      and p.proname not like '%_pre3610' and p.proname not like '%_pre3650' and p.proname not like '%_pre5255'
      and not exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%pg_temp')), 0::bigint);

-- ================================================================ 6. 6640 (REQ-1063): an e-Transfer unmatched for more than 3 days
select test.h57_offer('b5', 'Sven Ostergaard', 'sven.h57e@example.test', interval '30 days');
insert into test.h57 select 'o1', public.server_etransfer_receive(jsonb_build_object('source', 'bank_email', 'ref', '<h57-o1@example.test>', 'sender_name', 'SVEN OSTERGAARD',
  'amount_cents', test.h57_owed('b5'), 'memo', 'rental', 'bank_reference', 'CAH57REF0009', 'sent_at', now() - interval '5 days', 'verified', true));
insert into test.h57 select 'o2', public.server_etransfer_receive(jsonb_build_object('source', 'bank_email', 'ref', '<h57-o2@example.test>', 'sender_name', 'Unknown Payer',
  'amount_cents', 7777, 'memo', 'hi', 'sent_at', now() - interval '6 days'));
insert into test.h57 select 'o3', public.server_etransfer_receive(jsonb_build_object('source', 'bank_email', 'ref', '<h57-o3@example.test>', 'sender_name', 'SVEN OSTERGAARD',
  'amount_cents', 1111, 'memo', 'new', 'sent_at', now() - interval '1 day'));
select test.eq('6717 (REQ-1111): the name and amount owed match at once; the others start unmatched', (test.h57v('o1') ->> 'status') || '/' || (test.h57v('o2') ->> 'status') || '/' || (test.h57v('o3') ->> 'status'), 'matched/unmatched/unmatched');
select app.job_etransfer_overdue();
select app.job_etransfer_overdue();
select test.eq('over 3 days, the sender''s name and the amount owed: matched to the one booking, waiting for Finance (nothing recorded)',
  (select status || '/' || (booking_id = (test.h57b('b5')).id)::text from etransfer_receipts where id = (test.h57v('o1') ->> 'id')::uuid)
  || '/' || (select count(*) from tasks where task_type = 'etransfer_check' and booking_id = (test.h57b('b5')).id and status = 'open')::text
  || '/' || (select count(*) from manual_payments where booking_id = (test.h57b('b5')).id)::text, 'matched/true/1/0');
select test.eq('its Match e-Transfer To dos are closed',
  (select count(*) from tasks where task_type = 'etransfer_match' and related_id = (test.h57v('o1') ->> 'id')::uuid and status = 'open'), 0::bigint);
select test.eq('no name or amount match: stays unmatched with one Admin Overdue To do however often the job runs',
  (select status from etransfer_receipts where id = (test.h57v('o2') ->> 'id')::uuid) || '/'
  || (select count(*) from tasks where dedupe_key = 'etransfer_overdue:' || (test.h57v('o2') ->> 'id') and status = 'open')::text, 'unmatched/1');
select test.eq('under 3 days is left alone', (select status || '/' || (overdue_at is null)::text from etransfer_receipts where id = (test.h57v('o3') ->> 'id')::uuid), 'unmatched/true');
select test.eq('the job is closed to the browser roles', has_function_privilege('authenticated', 'app.job_etransfer_overdue(timestamptz, integer)', 'execute')::text, 'false');
-- 7311 (REQ-1063): every To do naming a still unmatched e-Transfer was closed with no decision: 3 days later it is raised again, once
update tasks set status = 'cancelled', completed_at = now(), completion_note = 'h57 closed without a decision'
 where status in ('open', 'in_progress', 'waiting')
   and (id = any (coalesce((select todo_task_ids from etransfer_receipts where id = (test.h57v('o2') ->> 'id')::uuid), '{}'::uuid[]))
        or title like '%' || (select receipt_number from etransfer_receipts where id = (test.h57v('o2') ->> 'id')::uuid) || '%');
select app.job_etransfer_overdue(now() + interval '1 day');
select test.eq('7311: under 3 days after the last raise, nothing is raised again',
  (select count(*) from tasks where dedupe_key = 'etransfer_overdue:' || (test.h57v('o2') ->> 'id') and status = 'open'), 0::bigint);
select app.job_etransfer_overdue(now() + interval '4 days');
select app.job_etransfer_overdue(now() + interval '4 days 1 hour');
select test.eq('7311: 3 days on with no open To do naming it, one fresh Overdue To do, however often the job runs',
  (select count(*) from tasks where dedupe_key = 'etransfer_overdue:' || (test.h57v('o2') ->> 'id') and status = 'open'), 1::bigint);

-- ================================================================ 7. 6717 (REQ-1111): no booking number, no request: the sender's name and the amount owed
select test.h57_offer('b6', 'Marco Evandro Doresca', 'marco.h57f@example.test', interval '36 days');
insert into test.h57 select 'n1', public.server_etransfer_receive(jsonb_build_object('source', 'bank_email', 'ref', '<h57-n1@example.test>', 'sender_name', 'MARCO EVANDRO BAPTISTE DORÉSCA',
  'amount_cents', test.h57_owed('b6'), 'bank_reference', 'CAH57REF0011', 'verified', true));
select test.eq('a middle name more and an accent: matched to the booking, Finance confirms (nothing recorded yet)',
  (test.h57v('n1') ->> 'status') || '/' || (test.h57v('n1') ->> 'booking_number') || '/' || (select match_how from etransfer_receipts where id = (test.h57v('n1') ->> 'id')::uuid)
  || '/' || (select count(*) from manual_payments where booking_id = (test.h57b('b6')).id)::text,
  'matched/' || (test.h57b('b6')).booking_number || '/the sender''s name and the amount owed on the booking/0');
select test.h57_offer('b7', 'Lena Twofold', 'lena.h57g@example.test', interval '42 days');
-- a week after b7, so the same weekdays and the same amount owed whatever day the test runs
select test.h57_offer('b8', 'Lena Twofold', 'lena.h57h@example.test', interval '49 days');
insert into test.h57 select 'n2', public.server_etransfer_receive(jsonb_build_object('source', 'bank_email', 'ref', '<h57-n2@example.test>', 'sender_name', 'LENA TWOFOLD',
  'amount_cents', test.h57_owed('b7')));
select test.eq('two bookings of that name owe that amount: unmatched, saying so',
  (test.h57v('n2') ->> 'status') || '/' || (select match_how from etransfer_receipts where id = (test.h57v('n2') ->> 'id')::uuid),
  'unmatched/More than one booking of this name owes this amount: choose the booking');
insert into test.h57 select 'n3', public.server_etransfer_receive(jsonb_build_object('source', 'bank_email', 'ref', '<h57-n3@example.test>', 'sender_name', 'MARCO DORESCA',
  'amount_cents', 1234));
select test.eq('the name without an amount owed is not enough', test.h57v('n3') ->> 'status', 'unmatched');
-- REQ-1112: the timing. A nickname sender, part of what is owed, and the renter texted a screenshot around then
select test.h57_offer('b9', 'Tomas Quintero', 'tomas.h57i@example.test', interval '54 days');
insert into phone_threads (number, match_kind, renter_id, booking_id) values ('+12895550990', 'renter', (test.h57b('b9')).renter_id, (test.h57b('b9')).id);
insert into phone_activity (thread_id, kind, direction, body, media, started_at, renter_id)
select id, 'text', 'in', null, '[{"url": "https://example.test/shot.jpg", "type": "image/jpeg"}]'::jsonb, timestamptz '2026-12-12 18:21:00+00', (test.h57b('b9')).renter_id
  from phone_threads where number = '+12895550990';
insert into test.h57 select 'n4', public.server_etransfer_receive(jsonb_build_object('source', 'bank_email', 'ref', '<h57-n4@example.test>', 'sender_name', 'bankrollz',
  'amount_cents', 5000, 'sent_at', '2026-12-12T18:23:03Z'));
select test.eq('a screenshot texted within 30 minutes and the booking owes at least this much: matched',
  (test.h57v('n4') ->> 'status') || '/' || (test.h57v('n4') ->> 'booking_number'), 'matched/' || (test.h57b('b9')).booking_number);
insert into test.h57 select 'n5', public.server_etransfer_receive(jsonb_build_object('source', 'bank_email', 'ref', '<h57-n5@example.test>', 'sender_name', 'bankrollz',
  'amount_cents', 5000, 'sent_at', '2026-12-12T20:23:03Z'));
select test.eq('two hours later, no text around it: unmatched', test.h57v('n5') ->> 'status', 'unmatched');

-- ================================================================ 8. 7548 (REQ-1354): a deposited, proven e-Transfer is recorded by itself, once
create function test.h57_in(p_key text, p_name text, p_cents bigint, p jsonb default '{}'::jsonb) returns text language plpgsql as $$
begin
  insert into test.h57 select p_key, public.server_etransfer_receive(jsonb_build_object('source', 'bank_email', 'ref', '<h57-' || p_key || '@example.test>', 'sender_name', p_name,
    'amount_cents', p_cents, 'bank_reference', 'CA1h57' || p_key || '9', 'verified', true, 'deposited', true, 'sender_check', 'signed by payments.interac.ca', 'sent_at', now()) || p);
  return test.h57v(p_key) ->> 'status';
end $$;
create function test.h57_paid(p text) returns text language sql stable as $$
  select coalesce(string_agg(covers || ':' || amount_cents, ',' order by covers, amount_cents), 'none') from manual_payments where booking_id = (test.h57b(p)).id and voided_at is null $$;
create function test.h57_rcpt(p text) returns text language sql stable as $$
  select status || '/' || coalesce((select booking_number from bookings b where b.id = booking_id), '-') from etransfer_receipts where id = (test.h57v(p) ->> 'id')::uuid $$;
create function test.h57_text(p_key text, p_number text, p_body text, p_dir text default 'in') returns void language plpgsql as $$
begin
  insert into phone_threads (number, match_kind, renter_id, booking_id) values (p_number, 'renter', (test.h57b(p_key)).renter_id, (test.h57b(p_key)).id) on conflict do nothing;
  insert into phone_activity (thread_id, kind, direction, body, started_at, renter_id, booking_id)
  select id, 'text', p_dir, p_body, now() - interval '3 hours', (test.h57b(p_key)).renter_id, (test.h57b(p_key)).id from phone_threads where number = p_number;
end $$;
-- what each booking owes is read before anything is sent
create function test.h57_rent(p text) returns bigint language sql stable as $$ select app.booking_part_open((test.h57b(p)).id, 'rental') + app.booking_part_open((test.h57b(p)).id, 'fees') $$;
select test.h57_offer(k, n, k || '.h57@example.test', make_interval(days => d)) from (values
  ('a1', 'Ada Winterbourne', 60), ('a22', 'Bruno Castellane', 66), ('a333', 'Ibrahim Solace', 72), ('a4444', 'Dana Ferrisworth', 78), ('a55555', 'Elio Marchetta', 84), ('a666666', 'Greta Holloway', 90),
  ('a7777777', 'Hanna Wexcombe', 96), ('a88888888', 'Hanna Osterberg', 102)) v(k, n, d);
insert into test.h57 select 'rent_' || k, to_jsonb(test.h57_rent(k)) from unnest(array['a1', 'a22', 'a333', 'a4444', 'a55555', 'a666666', 'a7777777', 'a88888888']) k;

-- the full name and all of it: the rental and the doubled deposit in one e-Transfer
select test.h57_in('a1in', 'ADA WINTERBOURNE', (test.h57v('rent_a1')::text)::bigint + 60000);
select test.eq('7548: recorded at once with no person: the rental, the deposit, and the booking is confirmed',
  test.h57_rcpt('a1in') || '/' || (test.h57b('a1')).status::text || '/' || test.h57_rent('a1')::text || '/' || (select sum(amount_cents) from manual_payments where booking_id = (test.h57b('a1')).id and voided_at is null)::text
  || '/' || (select count(*) from tasks where booking_id = (test.h57b('a1')).id and task_type like 'etransfer%' and status = 'open')::text,
  'recorded/' || (test.h57b('a1')).booking_number || '/confirmed/0/' || ((test.h57v('rent_a1')::text)::bigint + 60000)::text || '/0');
select test.h57_in('a1again', 'ADA WINTERBOURNE', 1000, '{"bank_reference":"CA1h57a1in9"}');
select test.eq('7548: a second notice with the same bank reference records nothing more', (select sum(amount_cents) from manual_payments where booking_id = (test.h57b('a1')).id and voided_at is null),
  (test.h57v('rent_a1')::text)::numeric + 60000);
select test.throws('7548: the same e-Transfer by hand is refused, whatever reference is typed', format($$select app.record_booking_payment(test.id('h57_admin'), jsonb_build_object('booking', '%s', 'covers', 'deposit',
  'method', 'e_transfer', 'amount_cents', %s, 'reference', 'e-transfer'))$$, (test.h57b('a1')).booking_number, (test.h57v('rent_a1')::text)::bigint + 60000), 'already recorded from the bank');
select test.throws('7548: or on another booking with the bank''s reference', format($$select app.record_booking_payment(test.id('h57_admin'), jsonb_build_object('booking', '%s', 'covers', 'deposit',
  'method', 'e_transfer', 'amount_cents', 5000, 'reference', 'CA1h57a1in9'))$$, (test.h57b('a22')).booking_number), 'already recorded on');

-- two e-Transfers for one booking: each its own payment, the rental first
select test.h57_in('a22x', 'Bruno Castellane', (test.h57v('rent_a22')::text)::bigint - 5000);
select test.h57_in('a22y', 'Bruno Castellane', 35000, format('{"memo":"%s"}', (test.h57b('a22')).booking_number)::jsonb);
select test.eq('7548: paid by two e-Transfers: both recorded, the plain deposit taken, an Admin asked once about the difference',
  test.h57_rcpt('a22x') || '/' || test.h57_rcpt('a22y') || '/' || test.h57_rent('a22')::text || '/' || (select amount_cents::text from deposits where booking_id = (test.h57b('a22')).id)
  || '/' || (select count(*) from tasks where dedupe_key = 'etransfer_deposit_short:' || (test.h57b('a22')).id)::text,
  'recorded/' || (test.h57b('a22')).booking_number || '/recorded/' || (test.h57b('a22')).booking_number || '/0/30000/1');

-- a nickname, and the exact amount in the texts (CC-10985: "1440.41 right?")
select test.h57_text('a333', '+12895550991', 'so ' || trim(to_char(((test.h57v('rent_a333')::text)::bigint + 20041) / 100.0, 'FM999999.00')) || ' right?');
select test.h57_in('a333in', 'ibi', (test.h57v('rent_a333')::text)::bigint + 20041);
select test.eq('7548: another name, but the exact amount is in that renter''s texts: recorded, split', test.h57_rcpt('a333in') || '/' || test.h57_rent('a333')::text
  || '/' || (select amount_cents::text from deposits where booking_id = (test.h57b('a333')).id), 'recorded/' || (test.h57b('a333')).booking_number || '/0/20041');

-- not proven, or not deposited: never recorded by itself
select test.h57_in('a4444p', 'Dana Ferrisworth', (test.h57v('rent_a4444')::text)::bigint, '{"verified":false}');
select test.eq('7548: an email that is not proven to be Interac''s only waits for Finance', (test.h57v('a4444p') ->> 'status') || '/' || test.h57_paid('a4444'), 'matched/none');
select app.door(test.id('h57_fin'), 'aal2', 'ops_do', 'etransfer_decide', jsonb_build_object('report', test.h57v('a4444p') ->> 'report_number', 'decision', 'confirm'));
select test.eq('7548: Finance confirms it: the receipt keeps its payments', (select status || '/' || (recorded_payment_ids <> '{}')::text from etransfer_receipts where id = (test.h57v('a4444p') ->> 'id')::uuid), 'recorded/true');

-- written by hand first, with a made-up reference: settled, not recorded a second time (CC-10864)
select app.record_booking_payment(test.id('h57_admin'), jsonb_build_object('booking', (test.h57b('a55555')).id, 'covers', 'deposit', 'method', 'e_transfer', 'amount_cents', 30000, 'reference', 'by text'));
select test.h57_in('a55555h', 'Elio Marchetta', 30000);
select test.eq('7548: recorded by hand before the email came: the notice is settled on that payment', test.h57_rcpt('a55555h') || '/' || test.h57_paid('a55555'),
  'recorded/' || (test.h57b('a55555')).booking_number || '/deposit:30000');

-- a Check e-Transfer already open, then the money is written by hand: Confirm received adds nothing
select test.h57_in('a55555c', 'Elio Marchetta', (test.h57v('rent_a55555')::text)::bigint, '{"verified":false}');
select app.record_booking_payment(test.id('h57_admin'), jsonb_build_object('booking', (test.h57b('a55555')).id, 'covers', 'later', 'method', 'e_transfer', 'amount_cents', x.c, 'reference', x.r))
  from (values ((test.h57v('rent_a55555')::text)::bigint - 1000, 'CA1h57a55555c9'), (1000, 'CA1h57a55555c9 (part 2)')) x(c, r);
insert into test.h57 select 'a55555d', app.door(test.id('h57_fin'), 'aal2', 'ops_do', 'etransfer_decide', jsonb_build_object('report', test.h57v('a55555c') ->> 'report_number', 'decision', 'confirm', 'reference', 'CA1h57a55555c9'));
select test.eq('7548: Confirm received on money already recorded closes the report and records nothing',
  coalesce(test.h57v('a55555d') ->> 'already_recorded', 'false') || '/' || (select count(*) from manual_payments where booking_id = (test.h57b('a55555')).id and voided_at is null)::text, 'true/3');

-- no clue yet: no To do for 10 minutes, then the booking number arrives by text and the job records it
select test.h57_in('a666666w', 'stranger', (test.h57v('rent_a666666')::text)::bigint + 1717);
select test.eq('7548: nobody is asked in the first 10 minutes', test.h57_rcpt('a666666w') || '/' || (select cardinality(todo_task_ids)::text from etransfer_receipts where id = (test.h57v('a666666w') ->> 'id')::uuid), 'unmatched/-/0');
select test.h57_text('a666666', '+12895550992', 'just sent $' || trim(to_char(((test.h57v('rent_a666666')::text)::bigint + 1717) / 100.0, 'FM999,999.00')) || ' from my friend');
select app.job_etransfer_pair(now());
select test.eq('7548: the text came, the job recorded it', test.h57_rcpt('a666666w') || '/' || test.h57_rent('a666666')::text, 'recorded/' || (test.h57b('a666666')).booking_number || '/0');
select test.h57_in('zz', 'Nobody Atall', 98765);
select app.job_etransfer_pair(now() + interval '11 minutes');
select app.job_etransfer_pair(now() + interval '12 minutes');
select test.eq('7548: still nothing after 10 minutes: one To do for Finance, once', test.h57_rcpt('zz') || '/'
  || (select count(*) from tasks where task_type = 'etransfer_match' and related_id = (test.h57v('zz') ->> 'id')::uuid and status = 'open')::text, 'unmatched/-/1');

-- another renter of the same first name has the same amount written by hand: this one is not settled on it
select app.record_booking_payment(test.id('h57_admin'), jsonb_build_object('booking', (test.h57b('a88888888')).id, 'covers', 'deposit', 'method', 'e_transfer', 'amount_cents', 12300, 'reference', 'by text'));
select test.h57_in('a7777777n', 'Hanna', 12300);
select test.eq('7548: a shared first name and amount does not settle it on another renter''s payment', test.h57_rcpt('a7777777n'), 'unmatched/-');
update etransfer_receipts set status = 'ignored', ignore_reason = 'h57 test' where id = (test.h57v('a7777777n') ->> 'id')::uuid;
-- a rep reports the deposit, then another e-Transfer (part of the rental) arrives: the report stays open
insert into etransfer_reports (booking_id, amount_cents, covers, reported_by, proof_document_id) values ((test.h57b('a7777777')).id, 1500, 'deposit', test.id('h57_admin'), (select min(id::text)::uuid from documents));
select test.h57_in('a7777777r', 'Hanna Wexcombe', (test.h57v('rent_a7777777')::text)::bigint);
select test.eq('7548: a report of a smaller e-Transfer is not closed by a bigger one', test.h57_rcpt('a7777777r') || '/' || (select status from etransfer_reports where booking_id = (test.h57b('a7777777')).id), 'recorded/' || (test.h57b('a7777777')).booking_number || '/open');
update etransfer_reports set status = 'declined', decided_at = now(), decided_by = test.id('h57_admin'), decline_reason = 'h57 test' where booking_id = (test.h57b('a7777777')).id;
-- reported after the site recorded it: Confirm received adds nothing
insert into etransfer_reports (booking_id, amount_cents, covers, reported_by, proof_document_id) values ((test.h57b('a7777777')).id, (test.h57v('rent_a7777777')::text)::bigint, 'deposit', test.id('h57_admin'), (select min(id::text)::uuid from documents));
select app.door(test.id('h57_fin'), 'aal2', 'ops_do', 'etransfer_decide', jsonb_build_object('report', (select report_number from etransfer_reports where booking_id = (test.h57b('a7777777')).id and status = 'open'), 'decision', 'confirm'));
select test.eq('7548: a report made after the site recorded it is closed, nothing added', test.h57_paid('a7777777') || '/' || (select count(*) from etransfer_reports where booking_id = (test.h57b('a7777777')).id and status = 'open')::text,
  (select string_agg(covers || ':' || amount_cents, ',' order by covers, amount_cents) from manual_payments where payment_id = any ((select recorded_payment_ids from etransfer_receipts where id = (test.h57v('a7777777r') ->> 'id')::uuid)::uuid[])) || '/0');
-- only a part written down under its bank reference: a person is asked for the rest, once
select app.record_booking_payment(test.id('h57_admin'), jsonb_build_object('booking', (test.h57b('a7777777')).id, 'covers', 'deposit', 'method', 'e_transfer', 'amount_cents', 5000, 'reference', 'CA1h57a7777777p9'));
select test.h57_in('a7777777p', 'Hanna Wexcombe', 8000);
select app.job_etransfer_pair(now() + interval '11 minutes');
select app.job_etransfer_pair(now() + interval '12 minutes');
select test.eq('7548: a part recorded under its reference is not all of it', test.h57_rcpt('a7777777p') || '/' || (select match_how like 'Only $50.00 of it is recorded%' from etransfer_receipts where id = (test.h57v('a7777777p') ->> 'id')::uuid)::text, 'unmatched/-/true');

-- a deposit is reported; the rental comes in parts that add up to more than it: the report waits for the deposit itself
select test.h57_offer(k, n, k || '.h57@example.test', make_interval(days => d)) from (values ('c111111111', 'Ivo Brantwood', 108), ('c1111111111', 'Jonas Ketterby', 114), ('c11111111111', 'Harriet Vellacott', 120), ('c111111111111', 'Wendell Oakhurst', 126)) v(k, n, d);
insert into test.h57 select 'rent_' || k, to_jsonb(test.h57_rent(k)) from unnest(array['c111111111', 'c1111111111']) k;
insert into etransfer_reports (booking_id, amount_cents, covers, reported_by, proof_document_id)
select (test.h57b(k)).id, c, 'deposit', test.id('h57_admin'), (select min(id::text)::uuid from documents) from (values ('c111111111', 25000), ('c1111111111', 1500)) v(k, c);
create function test.h57_report(p text) returns text language sql stable as $$
  select q.status || '/' || coalesce((select sum(m.amount_cents) from manual_payments m where m.booking_id = q.booking_id and m.covers = 'deposit' and m.voided_at is null), 0)::text
    from etransfer_reports q where q.booking_id = (test.h57b(p)).id $$;
select test.h57_in('c10x', 'Ivo Brantwood', 16000);
select test.h57_in('c10y', 'Ivo Brantwood', 16000);
select test.eq('REQ-1354: rental money never confirms a report of the deposit', test.h57_rcpt('c10x') || '/' || test.h57_rcpt('c10y') || '/' || test.h57_report('c111111111'),
  'recorded/' || (test.h57b('c111111111')).booking_number || '/recorded/' || (test.h57b('c111111111')).booking_number || '/open/0');
select test.throws('REQ-1354: nor can a person confirm it with the reference of the rental e-Transfer', $$select app.door(test.id('h57_fin'), 'aal2', 'ops_do', 'etransfer_decide',
  jsonb_build_object('report', (select report_number from etransfer_reports where booking_id = (test.h57b('c111111111')).id and status = 'open'), 'decision', 'confirm',
    'reference', (select bank_reference from etransfer_receipts where id = (test.h57v('c10x') ->> 'id')::uuid)))$$, 'is recorded as the deposit');
select test.h57_in('c10z', 'Ivo Brantwood', 25000);
select test.eq('REQ-1354: the reported amount arrives: it goes to the deposit, as reported, and the report is confirmed',
  test.h57_report('c111111111') || '/' || (test.h57_rent('c111111111') = (test.h57v('rent_c111111111')::text)::bigint - 32000)::text, 'confirmed/25000/true');
-- the deposit is held on a card by now, so nothing more is owed once the rental is in
insert into deposits (booking_id, amount_cents, status, method) select (test.h57b('c1111111111')).id, 30000, 'held', 'card_hold'
  on conflict (booking_id) do update set status = 'held', method = 'card_hold';
select test.h57_in('c11x', 'Jonas Ketterby', (test.h57v('rent_c1111111111')::text)::bigint);
select test.eq('REQ-1354: nor does the whole rental when the deposit is on a card', test.h57_rcpt('c11x') || '/' || test.h57_rent('c1111111111')::text || '/' || test.h57_report('c1111111111'),
  'recorded/' || (test.h57b('c1111111111')).booking_number || '/0/open/0');
update deposits set status = 'settled', released_cents = amount_cents, released_at = now(), release_approved_by = test.id('h57_admin') where booking_id = (test.h57b('c1111111111')).id;
select test.h57_in('c11y', 'Jonas Ketterby', 1500);
select test.eq('REQ-1354: the reported deposit arrives after the hold was released: recorded as the deposit, the report confirmed', test.h57_report('c1111111111'), 'confirmed/1500');

-- a report below or above what the deposit is: the deposit is paid in full first, the rest is rental, and no report is left to record it again
insert into etransfer_reports (booking_id, amount_cents, covers, reported_by, proof_document_id)
select x.id, app.deposit_for_method(x, 'e_transfer') + c, 'deposit', test.id('h57_admin'), (select min(d.id::text)::uuid from documents d)
  from (values ('c11111111111', 5000), ('c111111111111', -5000)) v(k, c) join bookings x on x.id = (test.h57b(k)).id;
select test.h57_in('c13x', 'Wendell Oakhurst', app.deposit_for_method(test.h57b('c111111111111'), 'e_transfer'));
select test.h57_in('c12x', 'Harriet Vellacott', app.deposit_for_method(test.h57b('c11111111111'), 'e_transfer') + 5000);
select test.eq('REQ-1354: a report of more than the deposit is confirmed once the deposit is paid in full, and so is one of less', test.h57_report('c11111111111') || '/' || test.h57_report('c111111111111'),
  format('confirmed/%s/confirmed/%s', app.deposit_for_method(test.h57b('c11111111111'), 'e_transfer'), app.deposit_for_method(test.h57b('c111111111111'), 'e_transfer')));

-- ---------------------------------------------------------------- REQ-1468: slightly over, then the AI, then the agent, then a person
select test.h57_offer(repeat('d', n), w, 'd' || n || '.h57@example.test', make_interval(days => 132 + (n - 14) * 6)) from (values
  (14, 'Orla Penhallow'), (15, 'Quentin Ashgrove'), (16, 'Quentin Ashgrove'), (17, 'Rhea Montclaire'), (18, 'Silas Thornbury'), (19, 'Tessa Birchwood')) v(n, w);
insert into test.h57 select 'rent_' || repeat('d', n), to_jsonb(test.h57_rent(repeat('d', n))) from generate_series(14, 19) n;
create function test.h57_all(p_n integer) returns bigint language sql stable as $$
  select (test.h57v('rent_' || repeat('d', p_n))::text)::bigint + app.deposit_for_method(test.h57b(repeat('d', p_n)), 'e_transfer') $$;
create function test.h57_pick(p_in text, p_n integer, p_who text, p_why text default 'their texts say they sent it') returns text language plpgsql as $$
begin
  return app.etransfer_pick((test.h57v(p_in) ->> 'id')::uuid, (test.h57b(repeat('d', p_n))).id, p_who, p_why) ->> 'status';
exception when others then return sqlerrm; end $$;
-- the renter was asked for the exact amount, a report of it was open, and the next whole dollar came
insert into etransfer_reports (booking_id, amount_cents, covers, reported_by, proof_document_id)
values ((test.h57b(repeat('d', 14))).id, test.h57_all(14), 'both', test.id('h57_admin'), (select min(d.id::text)::uuid from documents d));
select test.h57_in('d14in', 'ORLA PENHALLOW', test.h57_all(14) + 84);
select test.eq('REQ-1468: 84 cents over, the renter''s name, one booking: recorded by itself, the extra goes with the deposit, the report is confirmed',
  test.h57v('d14in') ->> 'status' || '/' || test.h57_paid(repeat('d', 14)) || '/' || (select q.status from etransfer_reports q where q.booking_id = (test.h57b(repeat('d', 14))).id),
  format('recorded/deposit:%s,rental:%s/confirmed', app.deposit_for_method(test.h57b(repeat('d', 14)), 'e_transfer') + 84, test.h57v('rent_' || repeat('d', 14))));
-- two bookings of one renter, both a few cents under: the code and the AI never guess, the agent may say which
update bookings set debit_deposit_cents = app.deposit_for_method(test.h57b(repeat('d', 16)), 'e_transfer') + test.h57_all(15) - test.h57_all(16) where id = (test.h57b(repeat('d', 16))).id;
select test.h57_in('d15in', 'Quentin Ashgrove', greatest(test.h57_all(15), test.h57_all(16)) + 50);
select test.eq('REQ-1468: two bookings that both fit: not recorded, and the AI is refused', test.h57v('d15in') ->> 'status' || '/' || (test.h57_pick('d15in', 15, 'the website AI') like '% fits as well')::text, 'unmatched/true');
select test.h57_in('d17low', 'Rhea Montclaire', test.h57_all(17) + 500);
select test.eq('REQ-1468: $5 over: the code leaves it, the AI may place it on the one booking of that name',
  test.h57v('d17low') ->> 'status' || '/' || test.h57_pick('d17low', 17, 'the website AI') || '/' || test.h57_pick('d17low', 17, 'the website AI'), 'unmatched/recorded/This e-Transfer is no longer waiting for its booking');
select test.h57_in('d18big', 'Silas Thornbury', test.h57_all(18) + 5000);
select test.h57_in('d18str', 'Unknown Person', test.h57_all(18));
select test.h57_in('d18unp', 'Silas Thornbury', test.h57_all(18) + 300, '{"verified":false}');
select test.eq('REQ-1468: refused: $50 over, a sender with nothing but the amount, a sender not proven, another renter''s booking',
  test.h57_pick('d18big', 18, 'the Finance agent') || '|' || test.h57_pick('d18str', 18, 'the Finance agent') || '|' || test.h57_pick('d18unp', 18, 'the Finance agent') || '|' || test.h57_pick('d18big', 19, 'the Finance agent') || '|' || test.h57_paid(repeat('d', 18)),
  'Nothing ties this e-Transfer to that booking, or the booking owes nothing like this amount|One sign alone (the amount is what is owed) is not enough|'
  || case when test.h57v('d18unp') ->> 'status' = 'matched' then 'This e-Transfer is no longer waiting for its booking' else 'The sender of this e-Transfer is not proven: a person checks the bank' end
  || '|Nothing ties this e-Transfer to that booking, or the booking owes nothing like this amount|none');
-- the ladder: the AI, then the agent, then one To do that says what both found
select test.mk_user('h57_agent', 'admin');
update agent_roles set user_id = test.id('h57_agent'), enabled = true where role = 'finance';
create function test.h57_step(p_in text) returns text language sql stable as $$
  select concat_ws('/', case when r.ai_at is null then 'ai waits' else 'ai done' end, coalesce((select e.status from agent_escalations e where e.id = r.agent_item), 'no agent'), cardinality(r.todo_task_ids) > 0)
    from etransfer_receipts r where r.id = (test.h57v(p_in) ->> 'id')::uuid $$;
update etransfer_receipts set created_at = now() - interval '5 minutes' where id in ((test.h57v('d15in') ->> 'id')::uuid, (test.h57v('d18str') ->> 'id')::uuid);
select app.job_etransfer_pair(date_trunc('hour', now()) + interval '1 minute' + (now() - date_trunc('hour', now())));
insert into test.h57 select 'd15s1', to_jsonb(test.h57_step('d15in'));
select test.eq('REQ-1468: the AI is given the bookings it may choose from, the likely ones first', (select (x #>> '{bookings,0,renter}') || '/' || (x #>> '{bookings,1,renter}') from jsonb_array_elements(public.server_etransfer_ai_due()) x where x ->> 'id' = test.h57v('d15in') ->> 'id'), 'Quentin Ashgrove/Quentin Ashgrove');
select public.server_etransfer_ai_result(jsonb_build_object('id', test.h57v('d15in') ->> 'id', 'booking', (test.h57b(repeat('d', 16))).booking_number, 'why', 'the later booking looks right'));
select app.job_etransfer_pair(date_trunc('hour', now()) + interval '1 minute' + (now() - date_trunc('hour', now())));
insert into test.h57 select 'd15s2', to_jsonb(test.h57_step('d15in'));
select test.eq('REQ-1468: first the AI (refused: two fit), then the agent, no person yet', (test.h57v('d15s1') #>> '{}') || ' > ' || (test.h57v('d15s2') #>> '{}'), 'ai waits/no agent/f > ai done/queued/f');
select test.eq('REQ-1468: two people of one name: the agent is refused as well', (test.h57_pick('d15in', 15, 'the Finance agent') like '% fits as well')::text, 'true');
update bookings set renter_id = (test.h57b(repeat('d', 15))).renter_id where id = (test.h57b(repeat('d', 16))).id;
select test.eq('REQ-1468: the agent, who read the messages, says which of the renter''s two bookings: recorded; a person''s match stays a check',
  app.etransfer_receipt_decide(test.id('h57_agent'), jsonb_build_object('receipt', test.h57v('d15in') ->> 'receipt_number', 'decision', 'match', 'booking', (test.h57b(repeat('d', 15))).booking_number, 'reason', 'their text names this booking')) ->> 'status'
  || '/' || (app.etransfer_receipt_decide(test.id('h57_admin'), jsonb_build_object('receipt', test.h57v('d18big') ->> 'receipt_number', 'decision', 'match', 'booking', (test.h57b(repeat('d', 18))).booking_number)) ->> 'status'), 'recorded/matched');
insert into test.h57 select 'd18a', to_jsonb(app.job_etransfer_pair(date_trunc('hour', now()) + interval '8 minutes' + (now() - date_trunc('hour', now()))));
update agent_escalations set status = 'handed_back', finished_at = now(), outcome = 'The name is on no booking of ours' where id = (select agent_item from etransfer_receipts where id = (test.h57v('d18str') ->> 'id')::uuid);
select app.job_etransfer_pair(date_trunc('hour', now()) + interval '8 minutes' + (now() - date_trunc('hour', now())));
select app.job_etransfer_pair(date_trunc('hour', now()) + interval '9 minutes' + (now() - date_trunc('hour', now())));
select test.eq('REQ-1468: when the agent gives up too, a person gets the To do with what was found', test.h57_step('d18str') || '/' ||
  (select bool_and(t.detail like '%The Finance agent: The name is on no booking of ours.%')::text from tasks t where t.status = 'open' and t.id = any ((select todo_task_ids from etransfer_receipts where id = (test.h57v('d18str') ->> 'id')::uuid)::uuid[])), 'ai done/handed_back/t/true');
-- a stranger pays exactly what one booking owes: another renter's texts of that hour never take it, by the AI or the agent
create function test.h57_owes(p_short bigint) returns void language sql as $$   -- d18 owes what d19 owes, less this
  update bookings set debit_deposit_cents = app.deposit_for_method(test.h57b(repeat('d', 18)), 'e_transfer') + test.h57_all(19) - test.h57_all(18) - p_short where id = (test.h57b(repeat('d', 18))).id $$;
select test.h57_owes(0);
select test.h57_text(repeat('d', 18), '+14165550918', 'Can you send me the pickup address please?');
update phone_activity set started_at = now() where body = 'Can you send me the pickup address please?' and booking_id = (test.h57b(repeat('d', 18))).id;
select test.h57_in('d19str', 'Zed Newcomer', test.h57_all(19));
insert into test.h57 select 'd19a', to_jsonb(test.h57_pick('d19str', 18, 'the website AI') || '|' || test.h57_pick('d19str', 18, 'the Finance agent'));
select test.h57_text(repeat('d', 18), '+14165550918', format('I sent %s', app.fmt_money(test.h57_all(19))));
select test.h57_owes(1500);
insert into test.h57 select 'd19b', to_jsonb(test.h57_pick('d19str', 18, 'the website AI') || '|' || test.h57_pick('d19str', 18, 'the Finance agent'));
select test.eq('REQ-1468: a text about something else, or one that names the amount on a booking that owes less, never takes what another booking owes exactly',
  regexp_replace((test.h57v('d19a') #>> '{}') || ' > ' || (test.h57v('d19b') #>> '{}'), 'CC-[0-9]+|\([^)]*\)', 'X', 'g') || ' > ' || test.h57_paid(repeat('d', 18)),
  'X fits as well|X fits as well > One sign alone X is not enough|One sign alone X is not enough > none');
create function test.h57_ignore() returns text language plpgsql as $$
begin
  return app.etransfer_receipt_decide(test.id('h57_agent'), jsonb_build_object('receipt', test.h57v('d19str') ->> 'receipt_number', 'decision', 'ignore', 'reason', 'not a renter of ours')) ->> 'status';
exception when others then return sqlerrm; end $$;
select test.h57_owes(0);
select test.eq('REQ-1468: the agent never sets aside an amount a booking owes; the renter whose own text names it gets it', test.h57_ignore() || '|' || test.h57_pick('d19str', 18, 'the website AI'),
  'It has the name, the number or the amount of a booking: match it, or hand it back to a person|recorded');
-- our own text of a near amount is no proof; a near amount pays the rental before the deposit; an old one goes to a person at once
select test.h57_text(repeat('d', 19), '+14165550919', format('Please send %s by Friday', app.fmt_money(test.h57_all(19) + 75)), 'out');
select test.h57_in('d19near', 'Yan Outsider', test.h57_all(19) + 75);
insert into test.h57 select 'd19c', to_jsonb(test.h57_rcpt('d19near') || '/' || test.h57_paid(repeat('d', 19)) || '/' || (test.h57_pick('d19near', 19, 'the Finance agent') like 'One sign alone%')::text);
select test.h57_in('d19rent', 'Tessa Birchwood', (test.h57v('rent_' || repeat('d', 19)) #>> '{}')::bigint + 50);
select test.h57_in('d19old', 'Xena Farouk', 12345, jsonb_build_object('sent_at', now() - interval '22 days'));
select test.eq('REQ-1468: our own text proves nothing for a near amount; a near rental amount pays the rental; one older than the job reads goes to a person now',
  (test.h57v('d19c') #>> '{}') || ' > ' || test.h57_paid(repeat('d', 19)) || ' > ' || (select (cardinality(todo_task_ids) > 0)::text from etransfer_receipts where id = (test.h57v('d19old') ->> 'id')::uuid),
  format('unmatched/-/none/true > fees:50,rental:%s > true', test.h57v('rent_' || repeat('d', 19)) #>> '{}'));
-- a stranger with the renter's first name; and the job that waited while another recorded it
select test.h57_in('d19part', 'Tessa Outsider', app.deposit_for_method(test.h57b(repeat('d', 19)), 'e_transfer'));
insert into test.h57 select 'd19d', to_jsonb(test.h57_pick('d19part', 19, 'the website AI') || '|' || test.h57_pick('d19part', 19, 'the Finance agent'));
select test.eq('REQ-1468: a shared first name and the amount are not enough without a text; one recorded meanwhile is never asked about',
  (test.h57v('d19d') #>> '{}') || '|' || (app.etransfer_receipt_unmatched_ask((test.h57v('d19rent') ->> 'id')::uuid) ->> 'status') || '|' || test.h57_step('d19rent'),
  'A shared name is not enough: no text of this renter goes with this amount|A shared name is not enough: no text of this renter goes with this amount|recorded|ai waits/no agent/f');
-- the same money, written down by hand a few cents off: never a second time, by the code, the AI or the agent
select test.h57_offer(repeat('e', n), w, 'e' || n || '.h57@example.test', make_interval(days => 170 + (n - 14) * 6)) from (values (14, 'Ursula Fenwick'), (15, 'Victor Halloran'), (16, 'Wanda Isherwood'), (17, 'Yorick Jessop')) v(n, w);
insert into test.h57 select 'rent_' || repeat('e', n), to_jsonb(test.h57_rent(repeat('e', n))) from generate_series(14, 17) n;
create function test.h57_hand(p_n integer, p_covers text, p_cents bigint) returns void language sql as $$
  select app.record_booking_payment(test.id('h57_admin'), jsonb_build_object('booking', (test.h57b(repeat('e', p_n))).id, 'covers', p_covers, 'method', 'e_transfer', 'amount_cents', p_cents, 'reference', 'etransfer', 'received_on', app.today())) $$;
create function test.h57_epick(p_in text, p_n integer, p_who text) returns text language plpgsql as $$
begin
  return app.etransfer_pick((test.h57v(p_in) ->> 'id')::uuid, (test.h57b(repeat('e', p_n))).id, p_who, 'their texts say they sent it') ->> 'status';
exception when others then return regexp_replace(sqlerrm, '^.* was already', 'was already'); end $$;
create function test.h57_erent(p_n integer) returns bigint language sql stable as $$ select (test.h57v('rent_' || repeat('e', p_n)) #>> '{}')::bigint $$;
-- the rental by hand, the bank shows 84 cents more; and all of it by hand, the renter's own text names the bank's amount
select test.h57_hand(14, 'rental', test.h57_erent(14));
select test.h57_in('e14in', 'Ursula Fenwick', test.h57_erent(14) + 84);
select test.h57_hand(15, 'rental', test.h57_erent(15));
select test.h57_hand(15, 'deposit', app.deposit_for_method(test.h57b(repeat('e', 15)), 'e_transfer'));
select test.h57_text(repeat('e', 15), '+14165550921', format('sent %s', app.fmt_money(test.h57_erent(15) + app.deposit_for_method(test.h57b(repeat('e', 15)), 'e_transfer') + 84)));
select test.h57_in('e15in', 'Victor Halloran', test.h57_erent(15) + 84 + (select sum(amount_cents)::bigint from manual_payments where booking_id = (test.h57b(repeat('e', 15))).id and covers = 'deposit'));
insert into test.h57 select 'e_picks', to_jsonb((select string_agg(test.h57_epick('e' || n || 'in', n, w), '|' order by n, w) from (values (14), (15)) a(n), (values ('the Finance agent'), ('the website AI')) b(w)));
select test.eq('REQ-1468: typed by hand a few cents off: the bank''s email of it is never recorded again, by the code, the AI or the agent',
  (test.h57v('e14in') ->> 'status') || '/' || (test.h57v('e15in') ->> 'status') || ' ' || (test.h57v('e_picks') #>> '{}') || ' ' || (select count(*) from manual_payments where booking_id in ((test.h57b(repeat('e', 14))).id, (test.h57b(repeat('e', 15))).id) and voided_at is null),
  'unmatched/unmatched ' || (select string_agg('was already written down by hand around that day, with no bank email of its own: a person checks whether it is this one', '|') from generate_series(1, 4)) || ' 3');
-- typed as a bank transfer, on the renter's other booking, far off, four days before: still a person's
select test.h57_offer(repeat('e', 18), 'Zelda Kirkbride', 'e18.h57@example.test', make_interval(days => 194));
select test.h57_offer(repeat('e', 19), 'Zelda Kirkbride', 'e19.h57@example.test', make_interval(days => 200));
update bookings set renter_id = (test.h57b(repeat('e', 18))).renter_id where id = (test.h57b(repeat('e', 19))).id;
select app.record_booking_payment(test.id('h57_admin'), jsonb_build_object('booking', (test.h57b(repeat('e', 19))).id, 'covers', 'rental', 'method', 'bank_transfer', 'amount_cents', 5000, 'reference', 'typed', 'received_on', app.today() - 4));
select test.h57_in('e18in', 'Zelda Kirkbride', test.h57_rent(repeat('e', 18)));
select test.eq('REQ-1468: a hand payment on the renter''s other booking, as a bank transfer, another amount: a person looks', (test.h57v('e18in') ->> 'status') || '/' || test.h57_epick('e18in', 18, 'the Finance agent'),
  'unmatched/was already written down by hand around that day, with no bank email of its own: a person checks whether it is this one');
-- the To do says so first, also when the message names the booking and it becomes a Check e-Transfer
select test.h57_in('e18oth', 'Zelda Kirkbride', 1234);
select test.h57_in('e18num', 'Zelda Kirkbride', 4321, jsonb_build_object('memo', (test.h57b(repeat('e', 18))).booking_number));
update etransfer_receipts set created_at = now() - interval '11 minutes' where id in ((test.h57v('e18in') ->> 'id')::uuid, (test.h57v('e18oth') ->> 'id')::uuid);
select app.etransfer_receipt_unmatched_ask((test.h57v(k) ->> 'id')::uuid) from (values ('e18in'), ('e18num'), ('e18oth')) x(k);
select test.eq('REQ-1468: the To do about money that may be typed by hand already says so before anything else', (select string_agg(r.status || ' ' || (exists (
    select 1 from tasks t where t.status = 'open' and (t.id = any (r.todo_task_ids) or (t.related_table = 'etransfer_reports' and t.related_id = r.report_id))
      and t.detail ~ '^CHECK FIRST: \$50\.00 on CC-[0-9]+ was already written down by hand'))::text, '|' order by r.sender_name, r.amount_cents desc)
  from etransfer_receipts r where r.id in ((test.h57v('e18in') ->> 'id')::uuid, (test.h57v('e18num') ->> 'id')::uuid, (test.h57v('e18oth') ->> 'id')::uuid)), 'matched true|matched true|unmatched true');
-- a number in the message is not enough when the sender's own booking waits for exactly this
select test.h57_in('e16in', 'Wanda Isherwood', test.h57_erent(16), jsonb_build_object('memo', (test.h57b(repeat('e', 17))).booking_number));
select test.eq('REQ-1468: the number of another renter''s booking, and the sender''s own booking owes exactly this: not recorded', (test.h57v('e16in') ->> 'status') || '/' || test.h57_paid(repeat('e', 17)) || '/' || test.h57_paid(repeat('e', 16)), 'unmatched/none/none');
-- (each of these bookings has its own length, so no two owe the same)
-- a bank account's name that paid for one renter before is that renter's; one word, or one that paid for two renters, is not
select test.h57_offer(repeat('f', n), w, 'f' || n || '.h57@example.test', make_interval(days => 310 + (n - 14) * 8), make_interval(days => n - 10)) from (values (14, 'Aurelio Bastos Pinheiro'), (15, 'Aurelio Bastos Pinheiro'), (16, 'Clementine Durrell'), (17, 'Dorian Eastwick')) v(n, w);
update bookings set renter_id = (test.h57b(repeat('f', 14))).renter_id where id = (test.h57b(repeat('f', 15))).id;
create function test.h57_part(p_n integer) returns bigint language sql stable as $$ select test.h57_rent(repeat('f', p_n)) $$;
-- the first one: a person confirms whose it is
create function test.h57_first(p_in text, p_name text, p_n integer) returns text language plpgsql as $$
begin
  perform test.h57_in(p_in, p_name, test.h57_part(p_n));
  perform app.etransfer_receipt_decide(test.id('h57_admin'), jsonb_build_object('receipt', test.h57v(p_in) ->> 'receipt_number', 'decision', 'match', 'booking', (test.h57b(repeat('f', p_n))).booking_number, 'covers', 'rental'));
  return app.etransfer_decide(test.id('h57_admin'), jsonb_build_object('booking', (test.h57b(repeat('f', p_n))).booking_number, 'decision', 'received'), 'aal2') ->> 'status';
end $$;
select test.h57_first('f14in', 'Aurel Minibank', 14);
select test.h57_in('f15in', 'AUREL MINIBANK', test.h57_part(15));
select test.eq('REQ-1468: the same sender''s next e-Transfer is recorded by itself', test.h57v('f15in') ->> 'status' || '/' || (select match_how like '%this sender paid for this renter before%' from etransfer_receipts where id = (test.h57v('f15in') ->> 'id')::uuid), 'recorded/true');
-- a renter who paid for a friend once stays himself, and any other amount of a known sender is no proof
select test.h57_offer(repeat('f', 18), 'Lucinda Farraday', 'f18.h57@example.test', make_interval(days => 234));
select test.h57_offer(repeat('f', 19), 'Magnus Thorvald', 'f19.h57@example.test', make_interval(days => 240));
create function test.h57_late(p_n integer) returns text language sql as $$   -- a second booking of that renter
  select test.h57_offer(repeat('f', p_n + 6), (select legal_name from renters where id = (test.h57b(repeat('f', p_n))).renter_id), 'x' || p_n || '.h57@example.test', make_interval(days => 246 + p_n), '2 days')::text;
  update bookings set renter_id = (test.h57b(repeat('f', p_n))).renter_id where id = (test.h57b(repeat('f', p_n + 6))).id;
  select 'ok' $$;
select test.h57_in('f18in', 'Magnus Thorvald', 5000, jsonb_build_object('memo', (test.h57b(repeat('f', 18))).booking_number));
select test.h57_in('f18own', 'Magnus Thorvald', test.h57_part(18));   -- what is left on the friend's booking, exactly
select test.h57_late(14);
select test.h57_in('f14odd', 'Aurel Minibank', 6100);
select test.eq('REQ-1468: a renter who once paid for a friend pays his own booking; a known sender''s other amount is not recorded by itself',
  (select b.booking_number = (test.h57b(repeat('f', 19))).booking_number from etransfer_receipts e left join bookings b on b.id = e.booking_id where e.id = (test.h57v('f18own') ->> 'id')::uuid)::text || '/' || (test.h57v('f14odd') ->> 'status'), 'true/unmatched');
-- another renter owes the same and says who sent it: what we remember never beats it, and nothing is recorded on the first renter
select test.h57_offer(repeat('f', 22), 'Nerissa Oakley', 'f22.h57@example.test', make_interval(days => 302), '2 days');
select test.h57_text(repeat('f', 22), '+14165550929', format('my dad just sent the %s e-transfer', app.fmt_money(test.h57_part(22))));
insert into test.h57 select 'f_owes', to_jsonb(test.h57_part(20) = test.h57_part(22));
select test.h57_in('f22in', 'Aurel Minibank', test.h57_part(22));
select test.eq('REQ-1468: two renters owe the same, one was paid for by this sender before: never the first one''s by memory',
  (test.h57v('f_owes') #>> '{}') || '/' || test.h57_paid(repeat('f', 20)) || '/' || (select count(*) from etransfer_receipts e where e.id = (test.h57v('f22in') ->> 'id')::uuid and e.booking_id = (test.h57b(repeat('f', 20))).id), 'true/none/0');
-- that one was placed on the other renter by their text, so this name now paid for two: give it another name, the rest is about one renter
update etransfer_receipts set sender_name = 'Oakley Senior' where id = (test.h57v('f22in') ->> 'id')::uuid;
create function test.h57_known20() returns text language plpgsql as $$   -- the second booking of that renter, with and without the other renter's report
declare v text; v_id uuid := (test.h57v('f14odd') ->> 'id')::uuid; w text;
begin
  begin
    update etransfer_receipts set amount_cents = test.h57_part(20) where id = v_id;
    update bookings set is_placeholder = true where id = (test.h57b(repeat('f', 22))).id;   -- not a candidate
    select case when bool_or(k.name_full) then 'yes' else 'no' end into v from app.etransfer_candidates(v_id) k where k.booking_id = (test.h57b(repeat('f', 20))).id;
    insert into etransfer_reports (booking_id, amount_cents, covers, reported_by, proof_document_id)
    values ((test.h57b(repeat('f', 17))).id, test.h57_part(20), 'rental', test.id('h57_admin'), (select min(d.id::text)::uuid from documents d));
    select case when bool_or(k.name_full) then 'yes' else 'no' end into w from app.etransfer_candidates(v_id) k where k.booking_id = (test.h57b(repeat('f', 20))).id;
    raise exception using errcode = 'P0H57';
  exception when sqlstate 'P0H57' then return v || '/' || w; end;
end $$;
-- what teaches: only a person's confirmation or a number; not a payment since voided or refunded; and a second renter of that name always counts
create function test.h57_knows() returns text language sql as $$
  select case when app.etransfer_payer((test.h57v('f14odd') ->> 'id')::uuid) = (test.h57b(repeat('f', 14))).renter_id then 'yes' else 'no' end $$;
create function test.h57_mem(p_sql text) returns text language plpgsql as $$   -- what is remembered after one change, which is then undone
declare v text;
begin
  begin
    execute p_sql;
    v := test.h57_knows();
    raise exception using errcode = 'P0H57';
  exception when sqlstate 'P0H57' then return v; end;
end $$;
create temp table h57_f as select e.id receipt, m.id manual, m.payment_id, m.booking_id, (select id from bookings where id = (test.h57b(repeat('f', 17))).id) other
  from etransfer_receipts e join manual_payments m on m.booking_id = e.booking_id and m.voided_at is null and m.amount_cents = e.amount_cents where e.id = (test.h57v('f14in') ->> 'id')::uuid;
grant select on h57_f to public;
select test.eq('REQ-1468: remembered: as it is / placed by the site on a text / voided / refunded / another renter paid once, by the site, on a text',
  test.h57_knows() || '/' || test.h57_mem($$update etransfer_receipts set match_how = 'Recorded by the site: the exact amount is in its texts' where id = (select receipt from h57_f)$$)
  || '/' || test.h57_mem($$select app.void_manual_payment(test.id('h57_admin'), (select manual from h57_f), 'h57 wrong booking')$$)
  || '/' || test.h57_mem($$insert into refunds (booking_id, payment_id, reason, amount_cents, status) select booking_id, payment_id, 'other', 100, 'pending_approval' from h57_f$$)
  || '/' || test.h57_mem($$update etransfer_receipts set status = 'recorded', match_how = 'Recorded by the site: the exact amount is in its texts', booking_id = (select other from h57_f), sender_name = 'Aurel Minibank'
                             where id = (test.h57v('f18in') ->> 'id')::uuid$$), 'yes/no/no/no/no');
-- the second renter's payment is voided and the job puts it back on the list: that renter still counts, for that e-Transfer and any other
select test.eq('REQ-1468: a payment for a second renter that was voided still makes the sender unsure', test.h57_mem($$with x as (
    update etransfer_receipts set status = 'unmatched', booking_id = null, sender_name = 'Aurel Minibank', not_on = array[(select other from h57_f)] where id = (test.h57v('f18in') ->> 'id')::uuid returning 1) select 1 from x$$)
  || '/' || test.h57_mem($$update etransfer_receipts set not_on = array[(select other from h57_f)] where id = (test.h57v('f14odd') ->> 'id')::uuid$$), 'no/no');
-- another renter's open report of that amount stops it too
select test.eq('REQ-1468: a sender we know, and another renter reported this amount: not by memory', (select test.h57_known20() ), 'yes/no');
-- a notice that is not proven, on a booking with a payment typed by hand: its To do says so as well
select test.h57_in('e18unp', 'Zelda Kirkbride', 3900, jsonb_build_object('verified', false, 'memo', (test.h57b(repeat('e', 18))).booking_number));
select test.eq('REQ-1468: the To do of a notice not proven names the payment typed by hand', (select bool_or(t.detail like 'CHECK FIRST:%')::text from etransfer_receipts r join tasks t on t.status = 'open'
  and (t.id = any (r.todo_task_ids) or (t.related_table = 'etransfer_reports' and t.related_id = r.report_id)) where r.id = (test.h57v('e18unp') ->> 'id')::uuid), 'true');
select test.h57_first('f16in', 'Aurel Minibank', 16);
select test.h57_in('f17in', 'Aurel Minibank', test.h57_part(17));
select test.eq('REQ-1468: a sender who paid for two renters is neither''s', test.h57v('f17in') ->> 'status' || '/' || (select count(*) from app.etransfer_candidates((test.h57v('f17in') ->> 'id')::uuid) k where k.name_full), 'unmatched/0');
update agent_roles set user_id = null, enabled = false where role = 'finance';

-- voided: back on the list, and never placed there again by itself
select app.void_manual_payment(test.id('h57_admin'), m.id, 'h57 wrong booking') from manual_payments m where m.booking_id = (test.h57b('a333')).id and m.voided_at is null;
select app.job_etransfer_pair(date_trunc('hour', now()));
select app.job_etransfer_pair(date_trunc('hour', now()));
select test.eq('7548: its payment was voided: the e-Transfer is on the list again for a person', test.h57_rcpt('a333in') || '/' || test.h57_paid('a333'), 'unmatched/-/none');

-- written by hand as an e-Transfer and no bank email of it a day later: one Admin To do
select app.job_etransfer_pair(date_trunc('hour', now()) + interval '2 days', now() - interval '1 day');
select app.job_etransfer_pair(date_trunc('hour', now()) + interval '2 days', now() - interval '1 day');
select test.eq('7548: only e-Transfers with no bank email are asked about, each once',
  (select count(*) from tasks t join manual_payments m on t.dedupe_key = 'etransfer_no_email:' || m.payment_id join etransfer_receipts e on m.payment_id = any (e.recorded_payment_ids))::text
  || '/' || (select coalesce(max(n), 0) from (select count(*) n from tasks where dedupe_key like 'etransfer_no_email:%' group by dedupe_key) x)::text, '0/1');
select test.eq('7548: the browser roles run none of it', (select count(*) from pg_proc p where p.pronamespace = 'app'::regnamespace
  and p.proname in ('etransfer_pair', 'etransfer_auto_record', 'etransfer_settle', 'etransfer_candidates', 'job_etransfer_pair', 'etransfer_decide', 'record_booking_payment', 'etransfer_receipt_unmatched', 'etransfer_pick', 'etransfer_ladder', 'server_etransfer_ai_due', 'server_etransfer_ai_result')
  and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))), 0::bigint);
