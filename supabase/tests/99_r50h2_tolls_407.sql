-- R50 hotfix 2 (5140): a 407 ETR statement as the reader now reads it (each line's date and minute, plate, entry and exit,
-- the toll with its camera and trip charges in the amount, the fees apart) is matched to whoever had the car at that minute
-- with the boundary margin of Program settings, and the renter is charged per the rules: the statement lines and one
-- administration fee per booking and statement, never a line near a rental's edge without a person's check. A ticket on
-- the same file goes the same way. Fixtures start with "rt7".
-- needs: 97_deposit_guard.sql
select test.suite('99 r50h2 tolls 407');
create table test.rt7 (k text primary key, v uuid);
create or replace function test.rt7(p text) returns uuid language sql stable as $$ select v from test.rt7 where k = p $$;
create or replace function test.rt7_at(p text) returns timestamptz language sql immutable as $$ select (p::timestamp at time zone 'America/Toronto') $$;

select test.mk_user('rt7_fin', 'va', 'finance');
select test.mk_owner('rt7_olive');
select test.mk_vehicle('RT7A', 'rt7_olive');
select test.mk_renter('rt7_rana');
select test.mk_renter('rt7_raj');
select test.mk_booking('RT7-1', 'RT7A', 'rt7_rana', '2026-11-02 10:00', '2026-11-04 10:00', 'closed');
select test.mk_booking('RT7-2', 'RT7A', 'rt7_raj', '2026-11-04 12:00', '2026-11-06 10:00', 'closed');
-- the margin this test runs at (30 minutes), the setting before it kept and put back at the end (99_ tests stay independent)
-- every dated row (an earlier file may have saved a newer one: the date of the trip picks the row)
create table test.rt7_margin as select id, toll_boundary_margin_minutes as m from program_settings;
update program_settings set toll_boundary_margin_minutes = 30;
-- REQ-1040: this file tests the match and the charge, so dispute-first is off here; its own checks are at the end
create table test.rt7_df as select id, toll_dispute_first as d from program_settings;
update program_settings set toll_dispute_first = false;

insert into test.rt7 select 'doc', (app.toll_read_document(test.id('rt7_fin'), jsonb_build_object('storage_path', 'tolls/2026/rt7-statement.pdf', 'mime_type', 'application/pdf', 'title', '2026-11-18 Statement.pdf')) ->> 'id')::uuid;
-- the lines as web/src/features/tolls/parse.ts reads the 407 PDF (parse.test.ts, "407 PDF"): amount = toll + camera + trip charge
insert into test.rt7 select 'r', (app.toll_read_save(test.id('rt7_fin'), jsonb_build_object(
  'method', 'pdf_text', 'document_id', test.rt7('doc'), 'file_name', '2026-11-18 Statement.pdf', 'mime_type', 'application/pdf', 'authority', '407 ETR', 'kind', 'toll_invoice',
  'statement_number', 'ST-0000000001', 'statement_date', '2026-11-18', 'due_on', '2026-12-08',
  'lines', jsonb_build_array(
     jsonb_build_object('plate', (select plate from vehicles where id = test.id('vehicle:RT7A')), 'occurred_at', '2026-11-03T08:15:00', 'amount_cents', 2658, 'fees_cents', 525, 'entry', 'Hwy 427', 'exit', 'Brock Rd', 'confidence', 95),
     jsonb_build_object('plate', (select plate from vehicles where id = test.id('vehicle:RT7A')), 'occurred_at', '2026-11-04T09:50:00', 'amount_cents', 1000, 'fees_cents', 525, 'entry', 'Hwy 401', 'exit', 'Hwy 403', 'confidence', 95),
     jsonb_build_object('plate', (select plate from vehicles where id = test.id('vehicle:RT7A')), 'occurred_at', '2026-11-04T11:00:00', 'amount_cents', 845, 'fees_cents', 525, 'confidence', 95),
     jsonb_build_object('plate', (select plate from vehicles where id = test.id('vehicle:RT7A')), 'occurred_at', '2026-11-04T12:45:00', 'amount_cents', 1225, 'fees_cents', 525, 'confidence', 95),
     jsonb_build_object('plate', (select plate from vehicles where id = test.id('vehicle:RT7A')), 'occurred_at', '2026-11-05T09:05:00', 'amount_cents', 900, 'fees_cents', 100, 'confidence', 95)))) ->> 'id')::uuid;
select test.eq('read: every line has its car and no problem (read with confidence, our plate, a date, an amount)',
  (select string_agg(l.line_no || ':' || coalesce(array_to_string(l.problems, ','), '') || ':' || (l.vehicle_id = test.id('vehicle:RT7A')), ' ' order by l.line_no) from toll_notice_read_lines l where l.read_id = test.rt7('r')),
  '1::true 2::true 3::true 4::true 5::true');

-- the margin moves the answer (a minute inside it is checked by a person)
update program_settings set toll_boundary_margin_minutes = 60;
select test.eq('margin 60: 45 minutes after the pickup is near the edge (medium, a person checks)',
  (select x ->> 'confidence' from app.match_toll_candidates(test.id('vehicle:RT7A'), test.rt7_at('2026-11-04 12:45'), false) x), 'medium');
update program_settings set toll_boundary_margin_minutes = 30;

select app.toll_read_confirm(test.id('rt7_fin'), jsonb_build_object('read', test.rt7('r'), 'charge', true));
select test.eq('match: each trip to whoever had the car at that minute (inside RT7-1; 10 minutes before its return; between rentals; 45 minutes into RT7-2; inside RT7-2)',
  (select string_agg(l.line_no || ':' || t.matched_to || ':' || coalesce(t.match_confidence, '') || ':' || coalesce((select booking_number from bookings b where b.id = t.booking_id), '-'), ' ' order by l.line_no)
     from toll_notice_read_lines l join toll_tickets t on t.id = l.toll_ticket_id where l.read_id = test.rt7('r')),
  '1:renter:high:RT7-1 2:unmatched:medium:- 3:unmatched:none:- 4:renter:high:RT7-2 5:renter:high:RT7-2');
select test.eq('charge: the high matches only (lines 1, 4, 5), never the line near the return',
  (select string_agg(l.line_no::text, ',' order by l.line_no) from toll_notice_read_lines l join toll_tickets t on t.id = l.toll_ticket_id where l.read_id = test.rt7('r') and t.amount_line_item_id is not null),
  '1,4,5');
select test.eq('charge: each booking pays its lines at the statement''s amounts (fees in) and one administration fee for the statement',
  (select string_agg(b.booking_number || ':' || (select sum(li.amount_cents) from booking_line_items li where li.booking_id = b.id and li.charge_type = 'toll_amount' and li.voided_at is null)
                     || '+' || (select count(*) from booking_line_items li where li.booking_id = b.id and li.charge_type = 'toll_admin_fee' and li.voided_at is null), ' ' order by b.booking_number)
     from bookings b where b.booking_number in ('RT7-1', 'RT7-2')),
  'RT7-1:2658+1 RT7-2:2125+1');
select test.eq('charge: the administration fee is the fee schedule''s toll fee', (select li.amount_cents from booking_line_items li where li.booking_id = test.id('booking:RT7-1') and li.charge_type = 'toll_admin_fee'),
  app.toll_ticket_admin_fee('toll_invoice', 'renter', test.id('booking:RT7-1')));
select test.eq('review: the near-edge line waits for a person: RT7-1 suggested, a Confirm task open, nothing charged',
  (select t.status || '/' || (t.match_evidence -> 'suggested' ->> 'booking_number') || '/' || (t.amount_line_item_id is null) || '/' ||
          (select count(*) from tasks k where k.dedupe_key = 'review_toll_match:' || t.id and k.status = 'open')
     from toll_tickets t join toll_notice_read_lines l on l.toll_ticket_id = t.id where l.read_id = test.rt7('r') and l.line_no = 2), 'logged/RT7-1/true/1');

-- a ticket read from the same kind of file: one line, its notice number, matched and charged with the ticket fee
insert into test.rt7 select 'doc2', (app.toll_read_document(test.id('rt7_fin'), jsonb_build_object('storage_path', 'tolls/2026/rt7-ticket.pdf', 'mime_type', 'application/pdf', 'title', 'Penalty notice')) ->> 'id')::uuid;
insert into test.rt7 select 't', (app.toll_read_save(test.id('rt7_fin'), jsonb_build_object(
  'method', 'pdf_text', 'document_id', test.rt7('doc2'), 'file_name', 'penalty.pdf', 'authority', 'City of Toronto', 'kind', 'parking',
  'lines', jsonb_build_array(jsonb_build_object('notice_number', 'PN 0000-0001', 'plate', (select plate from vehicles where id = test.id('vehicle:RT7A')),
                                                'occurred_at', '2026-11-05T14:32:00', 'amount_cents', 5000, 'place', '100 Queen St W', 'confidence', 90)))) ->> 'id')::uuid;
select app.toll_read_confirm(test.id('rt7_fin'), jsonb_build_object('read', test.rt7('t'), 'charge', true));
select test.eq('ticket: matched to the renter who had the car and charged with the ticket fee',
  (select t.matched_to || '/' || (select booking_number from bookings b where b.id = t.booking_id) || '/' || (t.amount_line_item_id is not null) || '/' ||
          (select count(*) from booking_line_items li where li.booking_id = t.booking_id and li.charge_type = 'ticket_admin_fee' and li.voided_at is null)
     from toll_tickets t join toll_notice_read_lines l on l.toll_ticket_id = t.id where l.read_id = test.rt7('t')), 'renter/RT7-2/true/1');

-- 5147 (review fix): a statement with a credit left out, or lines that do not add up, charges nothing by itself
insert into test.rt7 select 'doc3', (app.toll_read_document(test.id('rt7_fin'), jsonb_build_object('storage_path', 'tolls/2026/rt7-held.pdf', 'mime_type', 'application/pdf', 'title', 'Held statement.pdf')) ->> 'id')::uuid;
insert into test.rt7 select 'h', (app.toll_read_save(test.id('rt7_fin'), jsonb_build_object(
  'method', 'pdf_text', 'document_id', test.rt7('doc3'), 'file_name', 'Held statement.pdf', 'authority', '407 ETR', 'kind', 'toll_invoice', 'statement_number', 'ST-0000000002',
  'hold', jsonb_build_array('A credit or reversal was left out: 2026-11-07 Reversal -$7.00', 'The lines add up to 26.58, the statement says 19.58'),
  'lines', jsonb_build_array(jsonb_build_object('plate', (select plate from vehicles where id = test.id('vehicle:RT7A')), 'occurred_at', '2026-11-03T13:15:00', 'amount_cents', 2658, 'fees_cents', 525, 'confidence', 95)))) ->> 'id')::uuid;
select test.eq('hold: saved with the read', (select cardinality(charge_hold) from toll_notice_reads where id = test.rt7('h')), 2);
select app.toll_read_confirm(test.id('rt7_fin'), jsonb_build_object('read', test.rt7('h'), 'charge', true));
select test.eq('hold: the line is matched and imported, nothing charged, a Finance To do lists both items',
  (select t.matched_to || '/' || (t.amount_line_item_id is null) from toll_tickets t join toll_notice_read_lines l on l.toll_ticket_id = t.id where l.read_id = test.rt7('h')) || '/' ||
  (select queue || ':' || array_length(string_to_array(detail, E'\n'), 1) from tasks where dedupe_key = 'toll_read_hold:' || test.rt7('h') and status = 'open'), 'renter/true/finance:2');
insert into test.rt7 select 'h2', (app.toll_read_save(test.id('rt7_fin'), jsonb_build_object(
  'method', 'pdf_text', 'document_id', test.rt7('doc3'), 'file_name', 'Held statement.pdf', 'authority', '407 ETR', 'kind', 'toll_invoice', 'statement_number', 'ST-0000000003',
  'hold', jsonb_build_array('The lines add up to 12.25, the statement says 20.00'),
  'lines', jsonb_build_array(jsonb_build_object('plate', (select plate from vehicles where id = test.id('vehicle:RT7A')), 'occurred_at', '2026-11-03T14:15:00', 'amount_cents', 1225, 'fees_cents', 525, 'confidence', 95)))) ->> 'id')::uuid;
select app.toll_read_confirm(test.id('rt7_fin'), jsonb_build_object('read', test.rt7('h2'), 'charge', true, 'release_hold', true));
select test.eq('release: a person who checked the items confirms with release_hold; it charges, the release is in the audit log',
  (select (t.amount_line_item_id is not null)::text from toll_tickets t join toll_notice_read_lines l on l.toll_ticket_id = t.id where l.read_id = test.rt7('h2')) || '/' ||
  (select count(*) from audit_log a where a.action = 'toll_read_hold_release' and a.entity_id = test.rt7('h2')::text), 'true/1');

update program_settings p set toll_boundary_margin_minutes = r.m from test.rt7_margin r where r.id = p.id;

-- REQ-1040 (6560): dispute first. A new ticket starts at "dispute it first"; nothing is paid or charged until the dispute is lost.
update program_settings set toll_dispute_first = true;
-- REQ-1219: these two are disputed (Finance chose to: the stage is given); a notice with no grounds is tested below
insert into toll_tickets (id, kind, authority, notice_number, plate, vehicle_id, occurred_at, amount_cents, document_id, dispute_stage)
values (test.id('rt7:df1'), 'parking', 'City of Toronto', 'PN-DF-1', (select plate from vehicles where id = test.id('vehicle:RT7A')), test.id('vehicle:RT7A'),
        '2026-11-05 11:00 America/Toronto', 6000, test.rt7('doc2'), 'to_file'),
       (test.id('rt7:df2'), 'parking', 'City of Toronto', 'PN-DF-2', (select plate from vehicles where id = test.id('vehicle:RT7A')), test.id('vehicle:RT7A'),
        '2026-11-05 12:00 America/Toronto', 4000, test.rt7('doc2'), 'to_file');
select app.run_toll_match(test.id('rt7:df1'));
select app.run_toll_match(test.id('rt7:df2'));
select test.eq('dispute first: a ticket to dispute is matched, waits at to_file, and Finance has one To do to dispute it',
  (select t.matched_to || '/' || t.status || '/' || t.dispute_stage || '/' || (select count(*) from tasks k where k.dedupe_key = 'ticket_dispute:' || t.id and k.queue = 'finance' and k.status = 'open')
     from toll_tickets t where t.id = test.id('rt7:df1')), 'renter/matched/to_file/1');
select test.throws('dispute first: the issuer is not paid before the dispute', format('select app.record_toll_authority_payment(%L, %L, %L)', test.id('rt7:df1'), test.id('rt7_fin'), 'X-1'), 'Dispute this notice first');
select test.eq('dispute first: the renter is not charged before the dispute',
  (app.charge_toll_ticket(array[test.id('rt7:df1')], test.id('rt7_fin')) -> 0 ->> 'result') || '/' || (select (amount_line_item_id is null)::text from toll_tickets where id = test.id('rt7:df1')), 'failed/true');
select test.eq('dispute first: the steps give the issuer page and the booking, deposit and review links',
  (app.ticket_flow(test.id('rt7:df1'), '/admin') ->> 'next_step' like 'Dispute it with the issuer%')::text || '/'
  || jsonb_path_exists(app.ticket_flow(test.id('rt7:df1'), '/admin'), '$.links[*] ? (@.key == "issuer")')::text || '/'
  || jsonb_path_exists(app.ticket_flow(test.id('rt7:df1'), '/admin'), '$.links[*] ? (@.url == "/admin/bookings/RT7-2?tab=money")')::text || '/'
  || jsonb_path_exists(app.ticket_flow(test.id('rt7:df1'), '/staff'), '$.links[*] ? (@.url == "/staff/bookings/RT7-2/deposit-review")')::text, 'true/true/true/true');
-- REQ-1219 (7957): a parking ticket opened the speed camera page to pay
create function test.rt7_issuer(p_kind text, p_authority text) returns text language plpgsql as $$ declare v text; begin
  update toll_tickets set kind = p_kind, authority = p_authority where id = test.id('rt7:df1');
  select x ->> 'label' into v from jsonb_array_elements(app.ticket_flow(test.id('rt7:df1'), '/admin') -> 'links') x where x ->> 'key' = 'issuer';
  raise exception 'back' using errcode = 'P0099';
exception when sqlstate 'P0099' then return split_part(v, ':', 1); end $$;
select test.eq('dispute first: a parking ticket opens the city''s parking page, a camera fine its camera page',
  concat_ws('|', test.rt7_issuer('parking', 'Toronto'), test.rt7_issuer('parking', 'City of Toronto'), test.rt7_issuer('parking', 'North York'), test.rt7_issuer('camera_offence', 'Toronto'),
    test.rt7_issuer('camera_offence', 'City of Toronto, Ontario')),
  'Toronto|Toronto|Toronto|Toronto cameras (speed and red light)|Toronto cameras (speed and red light)');
select app.dispute_toll_ticket(test.id('rt7:df1'), test.id('rt7_fin'), 'The car was not ours at that time', 'filed', 'REF-1');
select test.eq('dispute filed: stage filed, the reference kept, the dispute To do done',
  (select t.status || '/' || t.dispute_stage || '/' || t.dispute_reference || '/' || (select count(*) from tasks k where k.dedupe_key = 'ticket_dispute:' || t.id and k.status = 'done')
     from toll_tickets t where t.id = test.id('rt7:df1')), 'disputed/filed/REF-1/1');
select test.throws('dispute filed: still not paid', format('select app.record_toll_authority_payment(%L, %L, %L)', test.id('rt7:df1'), test.id('rt7_fin'), 'X-1'), 'Dispute this notice first');
select test.throws('dispute filed: the decision needs a few words', format('select app.dispute_toll_ticket(%L, %L, null, %L)', test.id('rt7:df1'), test.id('rt7_fin'), 'lost'), 'decision');
select app.dispute_toll_ticket(test.id('rt7:df1'), test.id('rt7_fin'), null, 'lost', null, 'The city kept the ticket');
select test.eq('dispute lost: back to matched, an Admin To do to pay it, the steps now offer the charge',
  (select t.status || '/' || t.dispute_stage || '/' || (select count(*) from tasks k where k.dedupe_key = 'ticket_pay:' || t.id and k.queue = 'admin' and k.status = 'open')
          || '/' || (app.ticket_flow(t.id, '/admin') ->> 'can_pay') || '/' || (app.ticket_flow(t.id, '/admin') ->> 'can_charge')
     from toll_tickets t where t.id = test.id('rt7:df1')), 'matched/lost/1/true/true');
select app.record_toll_authority_payment(test.id('rt7:df1'), test.id('rt7_fin'), 'PAID-1');
create table test.rt7_ch as select app.charge_toll_ticket(array[test.id('rt7:df1')], test.id('rt7_fin')) -> 0 ->> 'result' as r;
select test.eq('dispute lost: paid to the issuer, then charged to the renter', (select (paid_by_company_at is not null)::text from toll_tickets where id = test.id('rt7:df1'))
  || '/' || (select r from test.rt7_ch) || '/' || (select (amount_line_item_id is not null)::text from toll_tickets where id = test.id('rt7:df1')), 'true/charged/true');
select app.dispute_toll_ticket(test.id('rt7:df2'), test.id('rt7_fin'), 'Signs were hidden', 'filed');
select app.dispute_toll_ticket(test.id('rt7:df2'), test.id('rt7_fin'), null, 'won', null, 'Cancelled by the city');
select test.eq('dispute won: closed, nobody pays, the renter is not charged',
  (select t.status || '/' || t.dispute_stage || '/' || (select count(*) from tasks k where k.related_id = t.id and k.status in ('open', 'in_progress')) from toll_tickets t where t.id = test.id('rt7:df2')), 'closed/won/0');
select test.throws('dispute won: it cannot be paid', format('select app.record_toll_authority_payment(%L, %L, %L)', test.id('rt7:df2'), test.id('rt7_fin'), 'X-2'), 'Dispute this notice first');
-- REQ-1219 (7296): only a notice with grounds is disputed; the rest are paid (Admin To do) and charged by the hourly job
insert into toll_tickets (id, kind, authority, notice_number, plate, vehicle_id, occurred_at, amount_cents, document_id)
values (test.id('rt7:g1'), 'parking', 'City of Toronto', 'PN-G-1', (select plate from vehicles where id = test.id('vehicle:RT7A')), test.id('vehicle:RT7A'),
        '2026-11-05 15:00 America/Toronto', 3000, test.rt7('doc2'));
insert into toll_tickets (id, kind, authority, notice_number, plate, vehicle_id, occurred_at, amount_cents, document_id, created_at)
values (test.id('rt7:g2'), 'parking', 'City of Toronto', 'PN-G-2', (select plate from vehicles where id = test.id('vehicle:RT7A')), test.id('vehicle:RT7A'),
        '2026-11-05 15:02 America/Toronto', 3000, test.rt7('doc2'), now() + interval '1 second'),
       (test.id('rt7:g3'), 'parking', 'City of Toronto', 'PN-G-3', 'ZZZ 999', null, '2026-11-05 16:00 America/Toronto', 2000, test.rt7('doc2'), now() + interval '1 second');
select app.run_toll_match(test.id('rt7:g1'));
select test.eq('grounds: no grounds is not disputed (no dispute To do); a duplicate and a plate not ours wait at to_file with the grounds in the To do',
  (select string_agg(t.notice_number || ':' || t.dispute_stage || ':' || (select count(*) from tasks k where k.dedupe_key = 'ticket_dispute:' || t.id and k.status = 'open'), ' ' order by t.notice_number)
     from toll_tickets t where t.id in (test.id('rt7:g1'), test.id('rt7:g2'), test.id('rt7:g3'))) || ' ' ||
  (select (detail like '%Grounds: The same charge is already on notice PN-G-1%')::text from tasks where dedupe_key = 'ticket_dispute:' || test.id('rt7:g2')),
  'PN-G-1:not_disputed:0 PN-G-2:to_file:1 PN-G-3:to_file:1 true');
select test.eq('grounds: the steps offer the charge and Finance may still dispute it',
  (app.ticket_flow(test.id('rt7:g1'), '/admin') ->> 'can_charge') || '/' || (app.ticket_flow(test.id('rt7:g1'), '/admin') ->> 'can_file') || '/' || (app.ticket_flow(test.id('rt7:g1'), '/admin') ->> 'next_step' like 'No grounds to dispute%'),
  'true/true/true');
select test.eq('system: no user is never Finance outside a server job', app.user_runs_finance(null)::text || '/' || app.user_runs_fleet(null)::text, 'false/false');
-- the job at 10:00 Toronto (inside its hours): the duplicate closed makes nothing change for it; g1 is paid (To do) and charged
create table test.rt7_job as select app.job_recover_charges('2026-11-20 10:00 America/Toronto'::timestamptz) as r;
select test.eq('job: the notice with no grounds is charged to the renter by the system, an Admin To do pays the issuer, the system flag is off again',
  (select t.status || '/' || (t.amount_line_item_id is not null) || '/' || (t.charged_by is null) from toll_tickets t where t.id = test.id('rt7:g1')) || '/' ||
  (select count(*) from tasks k where k.dedupe_key = 'ticket_pay:' || test.id('rt7:g1') and k.queue = 'admin' and k.status = 'open') || '/' ||
  (((select r from test.rt7_job) ->> 'tolls_charged')::int >= 1) || '/' || app.system_job_on()::text,
  'charged/true/true/1/true/false');
select test.eq('job: the notices to dispute are not charged and get no pay To do',
  (select count(*) from toll_tickets t where t.id in (test.id('rt7:g2'), test.id('rt7:g3')) and (t.amount_line_item_id is not null
     or exists (select 1 from tasks k where k.dedupe_key = 'ticket_pay:' || t.id))), 0::bigint);
select test.eq('job: once an hour (the second run of the same hour does nothing)',
  app.job_recover_charges('2026-11-20 10:30 America/Toronto'::timestamptz) ->> 'skipped', 'already run this hour');
-- the duplicate closed: re-graded to not disputed, its dispute To do cancelled
update toll_tickets set status = 'closed', closed_reason = 'test' where id = test.id('rt7:g1');
create table test.rt7_rg as select app.ticket_regrade('2026-11-20 11:00 America/Toronto'::timestamptz) as n;
select test.eq('regrade: the duplicate''s original is closed, so it has no grounds left: not disputed, the dispute To do cancelled',
  (select n from test.rt7_rg)::text || '/' || (select dispute_stage from toll_tickets where id = test.id('rt7:g2')) || '/' ||
  (select status from tasks where dedupe_key = 'ticket_dispute:' || test.id('rt7:g2')), '1/not_disputed/cancelled');
-- REQ-1219 (7301): a renter notice read from a 407 file without the statement is not skipped in silence: Finance gets the reason
insert into toll_tickets (id, kind, authority, notice_number, plate, vehicle_id, occurred_at, amount_cents)
values (test.id('rt7:g4'), 'parking', 'City of Toronto', 'PN-G-4', (select plate from vehicles where id = test.id('vehicle:RT7A')), test.id('vehicle:RT7A'),
        '2026-11-05 17:30 America/Toronto', 1500);
select app.run_toll_match(test.id('rt7:g4'));
create table test.rt7_job2 as select app.job_recover_charges('2026-11-20 12:00 America/Toronto'::timestamptz) as r;
select test.eq('job: a notice with no document is not charged; Finance gets a To do that names it',
  (select (t.amount_line_item_id is null)::text || '/' || t.matched_to from toll_tickets t where t.id = test.id('rt7:g4')) || '/' ||
  (select count(*) from tasks k where k.task_type = 'recover_charge_failed' and k.status = 'open' and k.detail like '%no copy of the notice%PN-G-4%'),
  'true/renter/1');
-- REQ-1230 (7342): the statement the agent downloaded is read again: the notice already logged gets the file, the read is done by
-- itself (nothing new on it), and the next hourly run charges the renter
insert into test.rt7 select 'doc5', (app.toll_read_document(test.id('rt7_fin'), jsonb_build_object('storage_path', 'tolls/2026/rt7-g4.pdf', 'mime_type', 'application/pdf', 'title', 'PN-G-4.pdf')) ->> 'id')::uuid;
create table test.rt7_r3 as select app.toll_read_save(test.id('rt7_fin'), jsonb_build_object(
  'method', 'pdf_text', 'document_id', test.rt7('doc5'), 'file_name', 'PN-G-4.pdf', 'mime_type', 'application/pdf', 'authority', 'City of Toronto', 'kind', 'parking',
  'lines', jsonb_build_array(jsonb_build_object('notice_number', 'PN-G-4', 'plate', (select plate from vehicles where id = test.id('vehicle:RT7A')),
     'occurred_at', '2026-11-05T17:30:00', 'amount_cents', 1500, 'confidence', 95)))) as r;
select test.eq('read again: the logged notice gets the file, its line is left out as already logged, the read is confirmed',
  (select (document_id = test.rt7('doc5'))::text from toll_tickets where id = test.id('rt7:g4')) || '/' ||
  (select l.status || ':' || (l.toll_ticket_id = test.id('rt7:g4')) || ':' || l.result_reason from toll_notice_read_lines l where l.read_id = ((select r from test.rt7_r3) ->> 'id')::uuid) || '/' ||
  (select status from toll_notice_reads where id = ((select r from test.rt7_r3) ->> 'id')::uuid) || '/' || ((select r from test.rt7_r3) ->> 'file_attached'),
  'true/excluded:true:Already logged: this file is now attached to it/confirmed/1');
create table test.rt7_job3 as select app.job_recover_charges('2026-11-20 13:00 America/Toronto'::timestamptz) as r;
select test.eq('read again: the next hourly run charges the renter of the notice that now has its copy',
  (select t.status || '/' || (t.amount_line_item_id is not null) from toll_tickets t where t.id = test.id('rt7:g4')), 'charged/true');
select test.eq('read again: the To do that said it was not charged closes by itself (7431)',
  (select string_agg(status, ',') from tasks where task_type = 'recover_charge_failed' and detail like '%PN-G-4%'), 'done');
-- REQ-1232 (7342): the issuer was paid (record_ticket_paid = Paid the authority): the pay To do closes by itself
select test.eq('pay: record_ticket_paid is the Paid the authority door', app.api_action('record_ticket_paid') ->> 'name', 'toll_authority_paid');
select app.record_toll_authority_payment(test.id('rt7:g4'), test.id('rt7_fin'), 'CONF-1');
select test.eq('pay: the pay To do of the notice is done once it is recorded as paid',
  (select string_agg(status, ',') from tasks where dedupe_key = 'ticket_pay:' || test.id('rt7:g4')), 'done');
select test.ok('pay: the agent is never given a pay To do or a card (paying waits for hard limits in code)', app.agent_finance_steps('ticket_pay') not like '%CARD%'
  and not exists (select 1 from pg_trigger g where g.tgname = 'tasks_agent_finance' and pg_get_triggerdef(g.oid) like '%ticket_pay%'));
-- REQ-1230/1232 (7342): the connector: read_toll_notice is previewed then confirmed (the web layer then reads the bytes); a notice
-- already paid is refused, so the agent never pays it twice
create table test.rt7_ps as select id, api_access_enabled e, api_calls_per_minute n from program_settings;
update program_settings set api_access_enabled = true, api_calls_per_minute = 600 where id is not null;
select test.mk_user('rt7_adm', 'admin');
create function test.rt7_h(p text) returns text language sql as $$ select encode(sha256(convert_to(p, 'UTF8')), 'hex') $$;
select app.api_key_create(test.id('rt7_adm'), test.id('rt7_adm'), 'Agent', array['admin:read', 'admin:write'], test.rt7_h('cc_live_rt7_key'), 'cc_live_rt7_');
create table test.rt7_pv as select app.api_call(test.rt7_h('cc_live_rt7_key'), 'read_toll_notice', jsonb_build_object('file_base64', 'JVBERi0xLjQ=', 'file_name', 's.pdf'), 'test') as r;
select test.eq('connector: read_toll_notice previews, then its confirm hands the bytes to the web layer (run toll_file)',
  ((select r from test.rt7_pv) #>> '{result,preview}') || '/' ||
  (app.api_call(test.rt7_h('cc_live_rt7_key'), 'read_toll_notice', jsonb_build_object('file_base64', 'JVBERi0xLjQ=', 'file_name', 's.pdf', 'confirm', true,
     'preview_id', (select r from test.rt7_pv) #>> '{result,preview_id}'), 'test') #>> '{result,run}'),
  'true/toll_file');
select test.eq('connector: a notice already recorded as paid is refused (never paid twice)',
  app.api_call(test.rt7_h('cc_live_rt7_key'), 'record_ticket_paid', jsonb_build_object('id', test.id('rt7:g4'), 'reference', 'CONF-2'), 'test') ->> 'status', '409');
-- REQ-1232: an agent key may never record a payment (agent paying waits for hard limits in code)
select test.mk_user('rt7_ag', 'va', 'finance');
insert into api_keys (user_id, kind, name, prefix, key_hash, scopes, created_by)
select test.id('rt7_ag'), kind, 'Finance agent', 'cc_live_rt7a', test.rt7_h('cc_live_rt7_agent'), scopes, test.id('rt7_adm') from api_keys where key_hash = test.rt7_h('cc_live_rt7_key');
create table test.rt7_ar as select role, user_id from agent_roles where role = 'finance';
update agent_roles set user_id = test.id('rt7_ag') where role = 'finance';
select test.eq('connector: the Finance agent cannot record a payment',
  app.api_call(test.rt7_h('cc_live_rt7_agent'), 'record_ticket_paid', jsonb_build_object('id', test.id('rt7:g1'), 'reference', 'AG-1'), 'test') ->> 'status', '403');
-- REQ-1231 (7410): the agent's key reads the sweep, and its steps never send it to the portal
select test.eq('connector: the Finance agent reads the ticket sweep and is never sent to a portal page',
  (app.api_call(test.rt7_h('cc_live_rt7_key'), 'ticket_sweep', '{}', 'test') ->> 'ok') || '/' || (app.agent_finance_steps('deposit_review_sweep') like '%Money > Deposit reviews%')::text
  || '/' || (app.api_action('record_ticket_check') ->> 'name'), 'true/false/ticket_sweep_record');
update agent_roles a set user_id = r.user_id from test.rt7_ar r where r.role = a.role;
update program_settings p set api_access_enabled = r.e, api_calls_per_minute = r.n from test.rt7_ps r where r.id = p.id;
-- REQ-1232 (7342): a ticket no booking matches is disputed after its first hour (a person may tie it meanwhile); a 407 trip is not
insert into toll_tickets (id, kind, authority, notice_number, plate, vehicle_id, occurred_at, amount_cents, document_id, created_at)
values (test.id('rt7:u1'), 'parking', 'City of Toronto', 'PN-U-1', (select plate from vehicles where id = test.id('vehicle:RT7A')), test.id('vehicle:RT7A'),
        '2026-11-12 15:00 America/Toronto', 4000, test.rt7('doc5'), now() - interval '2 hours'),
       (test.id('rt7:u2'), 'parking', 'City of Toronto', 'PN-U-2', (select plate from vehicles where id = test.id('vehicle:RT7A')), test.id('vehicle:RT7A'),
        '2026-11-12 16:00 America/Toronto', 4000, test.rt7('doc5'), now());
-- a near-edge match waiting for a person is not "no booking": never disputed with that claim
insert into toll_tickets (id, kind, authority, notice_number, plate, vehicle_id, occurred_at, amount_cents, document_id, created_at, match_evidence)
values (test.id('rt7:u3'), 'parking', 'City of Toronto', 'PN-U-3', (select plate from vehicles where id = test.id('vehicle:RT7A')), test.id('vehicle:RT7A'),
        '2026-11-12 17:00 America/Toronto', 4000, test.rt7('doc5'), now() - interval '2 hours', '{"decision": "review"}');
select app.run_toll_match(test.id('rt7:u1'));
select app.run_toll_match(test.id('rt7:u2'));
create table test.rt7_job4 as select app.job_recover_charges('2026-11-20 14:00 America/Toronto'::timestamptz) as r;
select test.eq('no booking: after an hour it waits to be disputed with the grounds in its To do; a new one waits, and neither gets a pay To do',
  (select string_agg(t.notice_number || ':' || t.matched_to || ':' || t.dispute_stage || ':' || (select count(*) from tasks k where k.dedupe_key = 'ticket_pay:' || t.id), ' ' order by t.notice_number)
     from toll_tickets t where t.id in (test.id('rt7:u1'), test.id('rt7:u2'), test.id('rt7:u3'))) || ' ' ||
  (select (detail like '%No booking matches this notice%')::text from tasks where dedupe_key = 'ticket_dispute:' || test.id('rt7:u1')),
  'PN-U-1:unmatched:to_file:0 PN-U-2:unmatched:not_disputed:0 PN-U-3:unmatched:not_disputed:0 true');

-- REQ-1219 (7296): the return charges (km, fuel) are billed by the hourly job (97_deposit_guard's helpers dgl, dg_hold, dgb, dgd)
-- DG-R: returned 2 days ago on a card hold, 100 km over, the return report done but not confirmed; nothing new damaged
select test.mk_vehicle('DGR', 'dgx_o');
select test.mk_booking('DG-R', 'DGR', 'dgx_r', test.dgl(-6), test.dgl(-2), 'returned', null, 'standard', null, null, test.dgl(-2));
select test.dg_hold('DG-R', now() + interval '2 days');
update bookings set odometer_out_km = 1000, odometer_in_km = 1000 + km_allowance_total + 100, fuel_out_pct = 100, fuel_in_pct = 100 where id = test.dgb('DG-R');
insert into condition_reports (vehicle_id, booking_id, kind, performed_at, completed_at, odometer_km, fuel_pct)
values (test.id('vehicle:DGR'), test.dgb('DG-R'), 'return', test.dgl(-2)::timestamp at time zone 'America/Toronto', test.dgl(-2)::timestamp at time zone 'America/Toronto',
        (select odometer_in_km from bookings where id = test.dgb('DG-R')), 100);
insert into booking_line_items (id, booking_id, charge_type, description, quantity, unit_amount_cents, amount_cents, hst_applies, hst_cents, revenue_class, stage, assessment_key, supporting_refs)
select test.id('line:DG-R-km'), test.dgb('DG-R'), f.code, 'Mileage overage: 100 km over', 100, 35, 3500, f.hst_applies, case when f.hst_applies then public.calc_hst(3500) else 0 end, f.revenue_class, 'check_in', 'mileage_overage', '{"km_out": 1000}'
  from fee_types f where f.code = 'mileage_overage';
update booking_line_items set evidence_status = 'overridden' where id = test.id('line:DG-R-km');
create table test.dg_job as select app.job_recover_charges((test.dgl(0, '12:00')::timestamp at time zone 'America/Toronto')) as r;
select test.eq('return charges: the job confirmed the return, issued the statement with the km line and took it from the deposit; nothing released, the rest held',
  (select (reviewed_at is not null)::text from condition_reports where booking_id = test.dgb('DG-R') and kind = 'return') || '/' ||
  (select (statement_id is not null)::text from booking_line_items where id = test.id('line:DG-R-km')) || '/' ||
  (select (applied_cents = (select amount_cents + hst_cents from booking_line_items where id = test.id('line:DG-R-km')))::text || '/' || released_cents || '/' || (held_back_cents = 100000 - applied_cents)::text from test.dgd('DG-R')),
  'true/true/true/0/true');
select test.eq('return charges: the renter is told (one extra charge email, the mileage kind)',
  (select count(*)::text || '/' || min(payload ->> 'charge_kind') from app_events where code = 'renter_extra_charge' and payload ->> 'booking_id' = test.dgb('DG-R')::text), '1/mileage');
select test.eq('return charges: no release or refund by the job', (select count(*) from payments where booking_id = test.dgb('DG-R') and kind in ('release', 'refund')), 0::bigint);

-- REQ-1219 (7431): a return with no readings is never silent. The clean-up keeps the return's own To do (it closed 108 of them as
-- "the booking is over"); a return with no such To do gets one, once; it closes by itself when the readings are in
select test.mk_vehicle('DGQR', 'dgx_o');
select test.mk_booking('DG-QR', 'DGQR', 'dgx_r', test.dgl(-6), test.dgl(-2), 'returned', null, 'standard', null, null, test.dgl(-2));
insert into condition_reports (id, vehicle_id, booking_id, kind, performed_at, details_pending)
select test.id('rep:DG-QR-' || k), test.id('vehicle:DGQR'), test.dgb('DG-QR'), k, test.dgl(-2)::timestamp at time zone 'America/Toronto', true from unnest(array['pickup', 'return']) k;
select app.raise_task(p_type => 'handover_details', p_title => 'DG-QR ' || k, p_booking => test.dgb('DG-QR'), p_related_table => 'condition_reports',
  p_related_id => test.id('rep:DG-QR-' || k), p_dedupe => 'handover_details:' || test.id('rep:DG-QR-' || k)) from unnest(array['pickup', 'return']) k;
select test.eq('readings: the clean-up closes the pickup To do of a car that is back, never the return one',
  (select string_agg(t.title, ',') from app.dh_resolved_tasks() d join tasks t on t.id = d.task_id where t.booking_id = test.dgb('DG-QR')), 'DG-QR pickup');
create function test.dgk() returns text language sql as $$
  select count(*) || '/' || count(*) filter (where status = 'open') || '/' || count(*) filter (where status = 'done') from tasks where task_type = 'return_reading_missing' and booking_id = test.dgb('DG-QR') $$;
create function test.dgk_job(p_hour text) returns text language plpgsql as $$ begin perform app.job_recover_charges(test.dgl(0, p_hour)::timestamp at time zone 'America/Toronto'); return test.dgk(); end $$;
select test.eq('readings: no second To do while the return one is open', test.dgk_job('13:00'), '0/0/0');
update tasks set status = 'cancelled' where booking_id = test.dgb('DG-QR') and task_type = 'handover_details';
select test.eq('readings: a return with no reading and no To do gets one, with no finished return report', test.dgk_job('14:00'), '1/1/0');
update bookings set odometer_out_km = 1000, odometer_in_km = 1100, fuel_out_pct = 100, fuel_in_pct = 100 where id = test.dgb('DG-QR');
select test.eq('readings: it closes by itself once they are in', test.dgk_job('15:00'), '1/0/1');
update bookings set odometer_in_km = null where id = test.dgb('DG-QR');
select test.eq('readings: closed by a person, it is not asked again', test.dgk_job('16:00'), '1/0/1');

-- REQ-1219 (7436): a toll charged on a return that never got its statement is billed all the same: statement, email, amount owed
insert into toll_tickets (id, kind, authority, notice_number, plate, vehicle_id, occurred_at, amount_cents, document_id, booking_id, matched_to, status, match_confidence, dispute_stage)
select test.id('rt7:qr'), 'toll_invoice', '407 ETR', 'QR-1', (select plate from vehicles where id = test.id('vehicle:DGQR')), test.id('vehicle:DGQR'),
       test.dgl(-4)::timestamp at time zone 'America/Toronto', 2000, test.rt7('doc5'), test.dgb('DG-QR'), 'renter', 'matched', 'high', 'not_disputed';
create function test.dgq() returns text language sql as $$
  select (select count(*) || ':' || count(distinct statement_id) || ':' || count(*) filter (where statement_id is null) from booking_line_items where booking_id = test.dgb('DG-QR') and toll_ticket_id is not null)
    || '/' || (select count(*) || ':' || min(payload ->> 'charged_from') from app_events where code = 'renter_extra_charge' and payload ->> 'booking_id' = test.dgb('DG-QR')::text)
    || '/' || (app.booking_balance_open(test.dgb('DG-QR')) = (select sum(amount_cents + hst_cents) from booking_line_items where booking_id = test.dgb('DG-QR') and toll_ticket_id is not null)) $$;
update bookings set card_on_file_id = null where id = test.dgb('DG-QR');   -- paid by e-Transfer: no card, so it is owed
select test.eq('toll fixture: no deposit and no card', (select count(*) from deposits where booking_id = test.dgb('DG-QR')), 0::bigint);
select test.dgk_job('17:00');
select test.eq('toll with no return statement: one statement with the toll and its fee, one email, the amount is owed', test.dgq(), '2:1:0/1:pay_link/true');
select test.dgk_job('18:00');
select test.eq('toll with no return statement: the next run bills nothing twice', test.dgq(), '2:1:0/1:pay_link/true');
select test.eq('toll email: plain words, and never "was taken" while it is still to pay',
  (select (x ->> 'charge_type') || '/' || (x ->> 'charge_payment_note') from (select app.ntf_payload_base('renter_extra_charge', e, '{}'::jsonb) x from app_events e
    where e.code = 'renter_extra_charge' and e.payload ->> 'booking_id' = test.dgb('DG-QR')::text) q) like 'Toll/$% is still to pay. We charge your card on file, or send you a secure link to pay it.', true);
-- a toll and km billed together with a card on file: the notice is marked billed, and a card not tried yet is never "was charged"
select test.mk_vehicle('DGMX', 'dgx_o');
select test.mk_booking('DG-MX', 'DGMX', 'dgx_r', test.dgl(-6), test.dgl(-2), 'returned', null, 'standard', null, null, test.dgl(-2));
update bookings set odometer_out_km = 1000, odometer_in_km = 1000 + km_allowance_total + 100, fuel_out_pct = 100, fuel_in_pct = 100 where id = test.dgb('DG-MX');
insert into condition_reports (vehicle_id, booking_id, kind, performed_at, completed_at, odometer_km, fuel_pct)
values (test.id('vehicle:DGMX'), test.dgb('DG-MX'), 'return', test.dgl(-2)::timestamp at time zone 'America/Toronto', test.dgl(-2)::timestamp at time zone 'America/Toronto',
        (select odometer_in_km from bookings where id = test.dgb('DG-MX')), 100);
insert into booking_line_items (booking_id, charge_type, description, quantity, unit_amount_cents, amount_cents, hst_applies, hst_cents, revenue_class, stage, assessment_key, supporting_refs, evidence_status)
select test.dgb('DG-MX'), charge_type, description, quantity, unit_amount_cents, amount_cents, hst_applies, hst_cents, revenue_class, stage, assessment_key, supporting_refs, evidence_status
  from booking_line_items where id = test.id('line:DG-R-km');
insert into toll_tickets (id, kind, authority, notice_number, plate, vehicle_id, occurred_at, amount_cents, document_id, booking_id, matched_to, status, match_confidence, dispute_stage)
select test.id('rt7:mx'), 'toll_invoice', '407 ETR', 'MX-1', (select plate from vehicles where id = test.id('vehicle:DGMX')), test.id('vehicle:DGMX'),
       test.dgl(-4)::timestamp at time zone 'America/Toronto', 2000, test.rt7('doc5'), test.dgb('DG-MX'), 'renter', 'matched', 'high', 'not_disputed';
select test.dgk_job('19:00');
select test.eq('toll billed with km: one email, the notice is on the statement and marked sent, and the card line is the truth',
  (select (t.booking_statement_id is not null) || '/' || (t.notified_at is not null) from toll_tickets t where t.id = test.id('rt7:mx')) || '/' ||
  (select string_agg(regexp_replace(app.ntf_payload_base('renter_extra_charge', e, '{}'::jsonb) ->> 'charge_payment_note', '[$][0-9.,]+', '$N', 'g'), '|') from app_events e
    where e.code = 'renter_extra_charge' and e.payload ->> 'booking_id' = test.dgb('DG-MX')::text),
  'true/true/$N will be charged to your card on file. If the card is declined, we send you a secure link to pay it.');
update program_settings set booking_return_auto_charges = true, statement_fuel_cents_per_eighth = 1000;
-- REQ-1219 (7630): readings entered after the return reach the booking and are billed; a wrong digit, a billed reading and other staff are refused
select test.mk_vehicle('DGLT', 'dgx_o');
select test.mk_booking('DG-LT', 'DGLT', 'dgx_r', test.dgl(-6), test.dgl(-2), 'returned', null, 'standard', null, null, test.dgl(-2));
insert into condition_reports (vehicle_id, booking_id, kind, performed_at, completed_at)
values (test.id('vehicle:DGLT'), test.dgb('DG-LT'), 'return', test.dgl(-2)::timestamp at time zone 'America/Toronto', test.dgl(-2)::timestamp at time zone 'America/Toronto');
create function test.dgset(p_user text, p jsonb) returns text language plpgsql as $$
declare r jsonb; begin
  r := public.door(test.id(p_user), 'aal2', 'ops_do', 'booking_readings_set', jsonb_build_object('booking', 'DG-LT', 'reason', 'Dashboard photo') || p);
  return coalesce(r ->> 'km_driven', 'none') || '/' || jsonb_array_length(r -> 'charges');
exception when others then return left(sqlerrm, 40); end $$;
select test.eq('late readings: a person who runs neither Fleet nor Finance is refused', test.dgset('dgx_r', '{"odometer_out_km": 1000}'), 'An Admin, Fleet or Finance corrects the ');
select test.eq('late readings: one reading alone charges nothing', test.dgset('rt7_fin', '{"odometer_out_km": 1000, "fuel_out_pct": 100}'), 'none/0');
select test.eq('late readings: a mistyped return is refused', test.dgset('rt7_fin', '{"odometer_in_km": 900}') || '|' || test.dgset('rt7_fin', '{"odometer_in_km": 101000}'),
  'The odometer at the return (900) is lowe|100000 km in 4 day(s) is not possible: c');
select test.eq('late readings: 100 km over is one charge', test.dgset('rt7_fin', jsonb_build_object('odometer_in_km', (select 1100 + km_allowance_total from bookings where id = test.dgb('DG-LT')), 'fuel_in_pct', 100)),
  (select km_allowance_total + 100 from bookings where id = test.dgb('DG-LT')) || '/1');
select test.eq('late readings: at the booking''s price', (select li.amount_cents from booking_line_items li where li.booking_id = test.dgb('DG-LT') and li.assessment_key = 'mileage_overage' and li.voided_at is null),
  (select 100 * overage_cents_per_km from bookings where id = test.dgb('DG-LT'))::bigint);
update booking_line_items set evidence_status = 'overridden' where booking_id = test.dgb('DG-LT') and assessment_key = 'mileage_overage';
select test.dgk_job('20:00');
select test.eq('late readings: the job bills them, and a billed reading is not changed',
  (select (statement_id is not null)::text from booking_line_items where booking_id = test.dgb('DG-LT') and assessment_key = 'mileage_overage' and voided_at is null) || '/' || test.dgset('rt7_fin', '{"odometer_out_km": 1050}'),
  'true/Booking DG-LT was already billed from th');
-- a person priced a key: their price stays (only km and fuel are worked out again); the pickup reading never empties the return report
select test.mk_vehicle('DGHP', 'dgx_o');
select test.mk_booking('DG-HP', 'DGHP', 'dgx_r', test.dgl(-6), test.dgl(-2), 'returned', null, 'standard', null, null, test.dgl(-2));
insert into condition_reports (vehicle_id, booking_id, kind, performed_at, completed_at, odometer_km, fuel_pct)
values (test.id('vehicle:DGHP'), test.dgb('DG-HP'), 'return', now(), now(), 9000, 80);
insert into booking_line_items (booking_id, charge_type, description, quantity, unit_amount_cents, amount_cents, hst_applies, hst_cents, revenue_class, stage, assessment_key, created_by)
select test.dgb('DG-HP'), f.code, 'Key', 1, 25000, 25000, false, 0, f.revenue_class, f.stage, 'lost_key_cost', test.id('rt7_fin') from fee_types f where f.code = 'lost_key_cost';
select app.booking_readings_set(test.id('rt7_adm'), '{"booking": "DG-HP", "odometer_out_km": 1000, "fuel_out_pct": 100, "reason": "Dashboard photo"}');
select test.eq('late readings: a price a person entered stays, the return report keeps its reading, and no km or fuel To do is needed',
  (select count(*) from booking_line_items where booking_id = test.dgb('DG-HP') and assessment_key = 'lost_key_cost' and voided_at is null) || '/' ||
  (select odometer_km || '/' || fuel_pct from condition_reports where booking_id = test.dgb('DG-HP') and kind = 'return') || '/' ||
  (select count(*) from tasks where dedupe_key = 'readings_review:' || test.dgb('DG-HP') and status = 'open'), '1/9000/80/0');
-- the review of Dec 25: a reviewed return follows a corrected reading down, a hand charge is never doubled, a closed booking gets
-- nothing new from any caller, and a car changed on the trip without its readings charges no kilometres
create function test.dgkm(p_no text, p_out integer, p_in integer) returns text language plpgsql as $$
declare r jsonb; begin
  r := app.booking_readings_set(test.id('rt7_adm'), jsonb_build_object('booking', p_no, 'odometer_out_km', p_out, 'odometer_in_km', p_in, 'reason', 'Dashboard photo'));
  return coalesce((select sum(li.quantity)::integer::text from booking_line_items li where li.booking_id = test.dgb(p_no) and li.voided_at is null and li.charge_type = 'mileage_overage'), 'none')
    || '/' || (select count(*) from tasks where dedupe_key = 'readings_review:' || test.dgb(p_no) and status = 'open');
exception when others then return left(sqlerrm, 40); end $$;
select test.mk_vehicle(v, 'dgx_o') from unnest(array['DGR1', 'DGR2', 'DGR3', 'DGR4', 'DGR5']) v;
select test.mk_booking('DG-R' || n, 'DGR' || n, 'dgx_r', test.dgl(-6), test.dgl(-2), 'returned', null, 'standard', null, null, test.dgl(-2)) from generate_series(1, 5) n;
select test.eq('late readings: 200 km over', test.dgkm('DG-R1', 1000, 2000), '200/0');
insert into condition_reports (vehicle_id, booking_id, kind, performed_at, completed_at, reviewed_at, reviewed_by)
select test.id('vehicle:DGR1'), test.dgb('DG-R1'), 'return', now(), now(), now(), test.id('rt7_adm');
select test.eq('late readings: on a reviewed return the waiting charge follows the corrected reading', test.dgkm('DG-R1', 1000, 1900) || '|' || test.dgkm('DG-R1', 1000, 1700), '100/0|none/0');
insert into booking_line_items (booking_id, charge_type, description, quantity, unit_amount_cents, amount_cents, hst_applies, hst_cents, revenue_class, stage, assessment_key, created_by)
select test.dgb('DG-R2'), f.code, 'By hand', 50, 100, 5000, false, 0, f.revenue_class, f.stage, 'fee:mileage_overage:x', test.id('rt7_fin') from fee_types f where f.code = 'mileage_overage';
select test.eq('late readings: km charged by hand stay the only km charge', test.dgkm('DG-R2', 1000, 2200), '50/1');
select app.handover_time_correct(test.id('rt7_adm'), jsonb_build_object('booking', test.dgb('DG-R2'), 'which', 'in', 'at', (select checked_in_at - interval '1 hour' from bookings where booking_number = 'DG-R2'), 'reason', 'Wrong hour'));
select test.eq('late readings: a time corrected later does not add them either',
  (select sum(quantity)::integer || '/' || count(*) from booking_line_items where booking_id = test.dgb('DG-R2') and charge_type = 'mileage_overage' and voided_at is null), '50/1');
update bookings set status = 'closed' where booking_number = 'DG-R3';
select test.eq('late readings: a closed booking is not charged', test.dgkm('DG-R3', 1000, 2200), 'none/0');
select app.handover_time_correct(test.id('rt7_adm'), jsonb_build_object('booking', test.dgb('DG-R3'), 'which', 'in', 'at', (select checked_in_at - interval '1 hour' from bookings where booking_number = 'DG-R3'), 'reason', 'Wrong hour'));
select test.eq('late readings: nor after a time correction', (select count(*) from booking_line_items where booking_id = test.dgb('DG-R3') and charge_type = 'mileage_overage' and voided_at is null), 0::bigint);
insert into booking_vehicle_swaps (booking_id, from_vehicle_id, to_vehicle_id, swapped_at, reason)
select b.id, test.id('vehicle:DGR1'), b.vehicle_id, b.pickup_at + interval '1 day', case b.booking_number when 'DG-R4' then 'Breakdown' else 'Car changed before pickup: asked' end from bookings b where b.booking_number in ('DG-R4', 'DG-R5');
-- reviewed first, readings after: no caller adds the charge by itself; a hand charge replaces the waiting automatic one
select test.mk_vehicle(v, 'dgx_o') from unnest(array['DGR6', 'DGR7']) v;
select test.mk_booking('DG-R' || n, 'DGR' || n, 'dgx_r', test.dgl(-6), test.dgl(-2), 'returned', null, 'standard', null, null, test.dgl(-2)) from generate_series(6, 7) n;
insert into condition_reports (vehicle_id, booking_id, kind, performed_at, completed_at, reviewed_at, reviewed_by)
select test.id('vehicle:DGR6'), test.dgb('DG-R6'), 'return', now(), now(), now(), test.id('rt7_adm');
select test.eq('late readings: a reviewed return gets no new charge, Finance has the To do', test.dgkm('DG-R6', 1000, 2200), 'none/1');
select app.return_auto_charges(test.dgb('DG-R6'));
select test.eq('late readings: nor from another caller', (select count(*) from booking_line_items where booking_id = test.dgb('DG-R6') and charge_type = 'mileage_overage' and voided_at is null), 0::bigint);
select test.eq('late readings: 400 km over', test.dgkm('DG-R7', 1000, 2200), '400/0');
select app.booking_named_fee_add(test.id('rt7_adm'), b, '{"fee": "km", "amount_cents": 5000, "note": "Agreed with the renter"}', 'Agreed') from bookings b where b.booking_number = 'DG-R7';
select test.eq('late readings: km added by hand replaces the charge worked out by itself',
  (select count(*) || '/' || sum(amount_cents) from booking_line_items where booking_id = test.dgb('DG-R7') and charge_type = 'mileage_overage' and voided_at is null), '1/5000');
-- the third review of Dec 25: the renter is never charged twice, and nothing waits on a bill that a later charge would sweep up
select test.mk_vehicle(v, 'dgx_o') from unnest(array['DGW1', 'DGW2', 'DGW3', 'DGW4', 'DGW5']) v;
select test.mk_booking('DG-W' || n, 'DGW' || n, 'dgx_r', test.dgl(-6 - d), test.dgl(-2 - d), 'returned', null, 'standard', null, null, test.dgl(-2 - d)) from (values (1, 0), (2, 0), (3, 0), (4, 18), (5, 0)) x(n, d);
create function test.dgfee(p_no text, p_note text) returns text language plpgsql as $$
begin
  perform app.booking_named_fee_add(test.id('rt7_adm'), b, jsonb_build_object('fee', 'km', 'amount_cents', 14000, 'note', p_note), 'Km') from bookings b where b.booking_number = p_no;
  return (select count(*) || '/' || sum(amount_cents) from booking_line_items where booking_id = test.dgb(p_no) and charge_type = 'mileage_overage' and voided_at is null);
exception when others then return left(sqlerrm, 44); end $$;
select test.dgkm('DG-W1', 1000, 1900);
insert into condition_reports (vehicle_id, booking_id, kind, performed_at, completed_at, reviewed_at, reviewed_by)
select test.id('vehicle:DGW' || n), test.dgb('DG-W' || n), 'return', now(), now(), now(), test.id('rt7_adm') from generate_series(1, 2) n;
select test.eq('late readings: a waiting charge that rose with the reading leaves nothing for Finance to add', test.dgkm('DG-W1', 1000, 2200), '400/0');
update booking_line_items set evidence_status = 'overridden' where booking_id = test.dgb('DG-W1') and voided_at is null;
select app.issue_booking_statement(test.dgb('DG-W1'), test.id('rt7_adm'), now());
select test.eq('late readings: once billed, the same km added by hand are refused, and only "In addition" goes on top',
  test.dgfee('DG-W1', 'Extra km of the trip') || '|' || test.dgfee('DG-W1', 'In addition: agreed with the renter'), 'Mileage overage: $140.00 is already on this |2/28000');
select app.issue_booking_statement(test.dgb('DG-W2'), test.id('rt7_adm'), now());
select test.eq('late readings: km after a reviewed and billed return are a To do that names the amounts', test.dgkm('DG-W2', 1000, 2200), 'none/1');
select test.eq('late readings: the To do says what is owed and what is on the booking',
  (select (detail like 'Kilometres: the readings come to $140.00, $0.00 is already on the booking, so $140.00 is not charged.%')::text from tasks where dedupe_key = 'readings_review:' || test.dgb('DG-W2') and status = 'open'), 'true');
do $$ declare v_doc uuid; v_di uuid; begin
  insert into documents (kind, storage_bucket, storage_path, booking_id) values ('repair_estimate', 'documents', 'test/' || gen_random_uuid(), test.dgb('DG-W2')) returning id into v_doc;
  insert into damage_intakes (vehicle_id, found_at, location, description, matched_to, status, booking_id, cost_cents, cost_document_id, cost_kind, shop_name)
  values (test.id('vehicle:DGW2'), now(), 'Rear bumper', 'Scrape found later', 'renter', 'matched', test.dgb('DG-W2'), 20000, v_doc, 'repair_estimate', 'Shop') returning id into v_di;
  perform app.bill_damage(v_di, test.id('rt7_adm'), now());
end $$;
select test.eq('late readings: damage billed after that bills the damage only',
  (select count(*) filter (where charge_type = 'damage_at_cost') || '/' || count(*) filter (where charge_type = 'mileage_overage') from booking_line_items where booking_id = test.dgb('DG-W2') and voided_at is null), '1/0');
select test.eq('late readings: the To do is done once Finance adds what it says, and the same amount is not taken twice',
  test.dgfee('DG-W2', 'Extra km of the trip') || '|' || test.dgfee('DG-W2', 'Extra km of the trip'), '1/14000|Mileage overage: $140.00 is already on this ');
select test.eq('late readings: that To do closed by itself', (select count(*) from tasks where dedupe_key = 'readings_review:' || test.dgb('DG-W2') and status = 'open'), 0::bigint);
insert into booking_vehicle_swaps (booking_id, from_vehicle_id, to_vehicle_id, swapped_at, reason)
select b.id, test.id('vehicle:DGW1'), b.vehicle_id, b.pickup_at + interval '1 day', 'Breakdown' from bookings b where b.booking_number = 'DG-W3';
select app.booking_readings_set(test.id('rt7_adm'), '{"booking": "DG-W3", "fuel_out_pct": 100, "fuel_in_pct": 50, "reason": "Dashboard photo"}');
select test.eq('late readings: the fuel of two cars is never compared: no charge, one To do',
  (select count(*) from booking_line_items where booking_id = test.dgb('DG-W3') and voided_at is null and charge_type in ('fuel', 'fuel_service_fee')) || '/' ||
  (select count(*) from tasks where dedupe_key = 'readings_review:' || test.dgb('DG-W3') and status = 'open'), '0/1');
select app.assess_check_in(test.dgb('DG-W3'), '{"pump_cost_cents": 9000}'::jsonb, test.id('rt7_fin'));
select app.assess_check_in(test.dgb('DG-W3'), '{}'::jsonb, null);
select test.eq('late readings: the pump price Finance entered after a car change is not dropped by the next automatic pass, nor its fee',
  (select string_agg(charge_type, '/' order by charge_type) from booking_line_items where booking_id = test.dgb('DG-W3') and voided_at is null and charge_type in ('fuel', 'fuel_service_fee')), 'fuel/fuel_service_fee');
select test.eq('late readings: on a return over 14 days old nothing waits that a later toll would bill', test.dgkm('DG-W4', 1000, 2200), 'none/1');
select app.return_auto_charges(test.dgb('DG-W4'));
do $$ begin
  perform set_config('app.readings_by_itself', 'on', true);
  perform app.assess_check_in(test.dgb('DG-W4'), '{}'::jsonb, test.id('rt7_adm'));
  perform set_config('app.readings_by_itself', '', true);
end $$;
select test.eq('late readings: nor from another caller on the old return', (select count(*) from booking_line_items where booking_id = test.dgb('DG-W4') and voided_at is null and charge_type = 'mileage_overage'), 0::bigint);
select test.dgkm('DG-W4', 1000, 1900);
select test.eq('late readings: a charge on top never replaces the one from the readings, and the To do keeps asking for that one',
  test.dgfee('DG-W4', 'In addition: off-road use') || '/' || (select detail like '%$0.00 is already on the booking, so $35.00%' from tasks where dedupe_key = 'readings_review:' || test.dgb('DG-W4') and status = 'open'), '1/14000/true');
insert into booking_line_items (booking_id, charge_type, description, quantity, unit_amount_cents, amount_cents, hst_applies, hst_cents, revenue_class, stage, assessment_key, created_by)
select test.dgb('DG-W5'), f.code, 'By hand', 1, 5000, 5000, false, 0, f.revenue_class, f.stage, 'fee:fuel:x', test.id('rt7_fin') from fee_types f where f.code = 'fuel';
select test.eq('late readings: fuel charged by hand and km charged by themselves: Finance is not asked to bill them again', test.dgkm('DG-W5', 1000, 2200), '400/0');
-- a hand charge made from a wrong reading; a waived hand charge; both never leave the renter with more than the readings come to
select test.mk_vehicle(v, 'dgx_o') from unnest(array['DGX1', 'DGX2']) v;
select test.mk_booking('DG-X' || n, 'DGX' || n, 'dgx_r', test.dgl(-6), test.dgl(-2), 'returned', null, 'standard', null, null, test.dgl(-2)) from generate_series(1, 2) n;
select test.dgkm('DG-X1', 1000, 2200);
select test.eq('late readings: a hand charge above the readings is refused', test.dgfee('DG-X1', 'Extra km') || '|' ||
  (select left(app.booking_readings_set(test.id('rt7_adm'), '{"booking": "DG-X1", "odometer_in_km": 2201, "reason": "Dashboard photo"}') ->> 'km_driven', 4)) || '|' || test.dgkm('DG-X1', 1000, 1900),
  '1/14000|1201|A km charge of $140.00 was set by a pers');
-- the same for a price an Admin changed or Finance took from the pump: lowered or waived first, then the reading is accepted
select test.mk_vehicle('DGX3', 'dgx_o');
select test.mk_booking('DG-X3', 'DGX3', 'dgx_r', test.dgl(-6), test.dgl(-2), 'returned', null, 'standard', null, null, test.dgl(-2));
select test.dgkm('DG-X3', 1000, 2200);
select app.booking_readings_set(test.id('rt7_adm'), '{"booking": "DG-X3", "fuel_out_pct": 100, "fuel_in_pct": 50, "reason": "Dashboard photo"}');
select app.assess_check_in(test.dgb('DG-X3'), '{"pump_cost_cents": 9000}'::jsonb, test.id('rt7_fin'));
update booking_line_items set override_by = test.id('rt7_adm'), override_reason = 'Goodwill', amount_cents = 10000 where booking_id = test.dgb('DG-X3') and assessment_key = 'mileage_overage' and voided_at is null;
create function test.dgfuel(p_in integer) returns text language plpgsql as $$
begin return app.booking_readings_set(test.id('rt7_adm'), jsonb_build_object('booking', 'DG-X3', 'fuel_in_pct', p_in, 'reason', 'Dashboard photo')) ->> 'fuel_in_pct';
exception when others then return left(sqlerrm, 13); end $$;
select test.eq('late readings: a price a person set does not stay above corrected readings', test.dgkm('DG-X3', 1000, 1800) || '|' || test.dgfuel(100) || '|' || test.dgfuel(90), 'A km charge of $100.00 was set by a pers|A fuel charge|A fuel charge');
update booking_line_items set amount_cents = 1000, override_by = test.id('rt7_adm'), override_reason = 'Lower' where booking_id = test.dgb('DG-X3') and assessment_key = 'fuel' and voided_at is null;
select test.eq('late readings: the refuelling fee counts with the fuel price a person set', (select sum(amount_cents)::text from booking_line_items where booking_id = test.dgb('DG-X3') and voided_at is null and charge_type in ('fuel', 'fuel_service_fee'))
  || '|' || test.dgfuel(98), (1000 + (app.settings()).refuel_fee_cents)::text || '|A fuel charge');
update booking_line_items set voided_at = now(), void_reason = 'Waived by an Admin: wrong reading' where booking_id = test.dgb('DG-X3') and voided_at is null;
select test.eq('late readings: once it is waived the reading is accepted and nothing is charged', test.dgfuel(100) || '|' || test.dgkm('DG-X3', 1000, 1800), '100|none/0');
select test.dgkm('DG-X2', 1000, 2200);
select test.dgfee('DG-X2', 'Extra km');
update booking_line_items set voided_at = now(), void_reason = 'Waived by an Admin: goodwill' where booking_id = test.dgb('DG-X2') and assessment_key like 'fee:%' and voided_at is null;
select app.return_auto_charges(test.dgb('DG-X2'));
select test.eq('late readings: a waived hand charge is not replaced by one worked out by itself, and Finance is not asked for it',
  (select count(*) from booking_line_items where booking_id = test.dgb('DG-X2') and charge_type = 'mileage_overage' and voided_at is null) || '/' ||
  (select count(*) from tasks where dedupe_key = 'readings_review:' || test.dgb('DG-X2') and status = 'open'), '0/0');
-- 7717: a toll on an old return is billed alone; the km waiting there is Finance's to bill
select test.mk_vehicle('DGO1', 'dgx_o');
select test.mk_booking('DG-O1', 'DGO1', 'dgx_r', test.dgl(-29), test.dgl(-20), 'returned', null, 'standard', null, null, test.dgl(-20));
insert into condition_reports (vehicle_id, booking_id, kind, performed_at, completed_at, reviewed_at, reviewed_by)
select test.id('vehicle:DGO1'), test.dgb('DG-O1'), 'return', now(), now(), now(), test.id('rt7_adm');
insert into booking_statements (booking_id, statement_number, kind, issued_at, charges_cents, hst_cents, interest_starts_on)
values (test.dgb('DG-O1'), 'RS-DGO1', 'check_in', now() - interval '19 days', 0, 0, app.today());
insert into booking_line_items (booking_id, charge_type, description, quantity, unit_amount_cents, amount_cents, hst_applies, hst_cents, revenue_class, stage, assessment_key, supporting_refs)
select test.dgb('DG-O1'), f.code, x.d, 1, x.c, x.c, false, 0, f.revenue_class, 'after_return', x.k, '{"note": "test"}'::jsonb
  from (values ('mileage_overage', 'Km', 17500, 'mileage_overage'), ('toll_amount', 'Toll', 2000, null)) x(t, d, c, k) join fee_types f on f.code = x.t;
update booking_line_items set evidence_status = 'overridden', evidence_override_by = test.id('rt7_adm'), evidence_override_reason = 'test' where booking_id = test.dgb('DG-O1');
create function test.dgbill(p_by uuid) returns text language plpgsql as $$
declare v jsonb;
begin
  perform set_config('app.system_job', case when p_by is null then 'on' else '' end, true);
  v := app.charge_after_rental(test.dgb('DG-O1'), p_by);
  return coalesce((select charges_cents::text from booking_statements where id = (v ->> 'statement_id')::uuid), v ->> 'waiting_for'); end $$;
select test.eq('late readings: another charge on an old return is billed by itself without the km there',
  test.dgbill(null) || '|' || test.dgbill(null), '2000|finance');
select test.eq('late readings: Finance is told what was left out, and bills it',
  (select count(*) from tasks where dedupe_key = 'recover_charge_review:' || test.dgb('DG-O1') and status = 'open') || '|' || test.dgbill(test.id('rt7_fin')), '1|17500');
select test.eq('late readings: a car changed on the trip without its readings charges no km, Finance is told', test.dgkm('DG-R4', 1000, 70000), 'none/1');
-- 7717: part of what a closed booking owes was added: the To do stays, with the rest
select test.mk_vehicle('DGO2', 'dgx_o');
select test.mk_booking('DG-O2', 'DGO2', 'dgx_r', test.dgl(-6), test.dgl(-2), 'returned', null, 'standard', null, null, test.dgl(-2));
insert into condition_reports (vehicle_id, booking_id, kind, performed_at, completed_at, reviewed_at, reviewed_by)
select test.id('vehicle:DGO2'), test.dgb('DG-O2'), 'return', now(), now(), now(), test.id('rt7_adm');
select test.dgkm('DG-O2', 1000, 2200);
update bookings set status = 'closed' where id = test.dgb('DG-O2');
select app.booking_named_fee_add(test.id('rt7_adm'), b, '{"fee": "km", "amount_cents": 5000, "note": "Part of the extra km"}'::jsonb, 'Km') from bookings b where b.booking_number = 'DG-O2';
select test.eq('late readings: a To do of a closed booking stays open for the rest',
  (select status || '/' || (detail like '%so $90.00 is not charged%') from tasks where dedupe_key = 'readings_review:' || test.dgb('DG-O2')), 'open/true');
select test.eq('late readings: a car changed before the pickup keeps the mistyped digit check', test.dgkm('DG-R5', 10000, 100500), '90500 km in 4 day(s) is not possible: ch');
-- a return undone: the To do is cancelled, not done, also when a charge is voided on the way, so the next return can raise it again
select test.mk_vehicle('DGX5', 'dgx_o');
select test.mk_booking('DG-X5', 'DGX5', 'dgx_r', test.dgl(-6), test.dgl(-2), 'returned', null, 'standard', null, null, test.dgl(-2));
insert into booking_vehicle_swaps (booking_id, from_vehicle_id, to_vehicle_id, swapped_at, reason)
select b.id, test.id('vehicle:DGW1'), b.vehicle_id, b.pickup_at + interval '1 day', 'Breakdown' from bookings b where b.booking_number = 'DG-X5';
select app.booking_readings_set(test.id('rt7_adm'), '{"booking": "DG-X5", "fuel_out_pct": 100, "fuel_in_pct": 50, "reason": "Dashboard photo"}');
select test.dgfee('DG-X5', 'In addition: off-road use');
select app.booking_undo_return(test.id('rt7_adm'), '{"booking": "DG-X5", "reason": "Recorded by mistake", "confirm": true}');
select test.eq('late readings: undoing a return cancels its To do, so the next return can raise it',
  (select string_agg(t.status::text, ',') || '/' || (select status from bookings where id = test.dgb('DG-X5')) || '/' || (select count(*) from booking_line_items where booking_id = test.dgb('DG-X5') and voided_at is not null)
     from tasks t where t.dedupe_key = 'readings_review:' || test.dgb('DG-X5')), 'cancelled/on_rent/1');
-- the one screen on a return already recorded: it was refused, or never reached the booking
select test.mk_vehicle('DGOS', 'dgx_o');
select test.mk_booking('DG-OS', 'DGOS', 'dgx_r', test.dgl(-6), test.dgl(-2), 'returned', null, 'standard', null, null, test.dgl(-2));
select app.handover_one_screen(test.id('rt7_adm'), jsonb_build_object('booking', 'DG-OS', 'kind', 'return', 'odometer_km', 5000, 'fuel_pct', 50));
select app.handover_one_screen(test.id('rt7_adm'), jsonb_build_object('booking', 'DG-OS', 'kind', 'return', 'odometer_km', 6000));
select test.mk_user('rt7_fld', 'field', null, 'driver');
do $$ begin
  perform app.handover_one_screen(test.id('rt7_fld'), jsonb_build_object('booking', 'DG-OS', 'kind', 'return', 'odometer_km', 7000));
  perform test.eq('one screen after the return: a field person with no job on it is refused', 'accepted', 'refused');
exception when insufficient_privilege then perform test.eq('one screen after the return: a field person with no job on it is refused', 'refused', 'refused'); end $$;
select test.mk_user('rt7_sls', 'va', 'sales');
do $$ begin
  perform app.handover_one_screen(test.id('rt7_sls'), jsonb_build_object('booking', 'DG-OS', 'kind', 'pickup', 'odometer_km', 4000));
  perform test.eq('one screen after the return: Sales cannot add a reading that is billed', 'accepted', 'refused');
exception when insufficient_privilege then perform test.eq('one screen after the return: Sales cannot add a reading that is billed', 'refused', 'refused'); end $$;
insert into self_handovers (booking_id, kind, submitted_by, at, photos, status)
select id, 'pickup', test.id('dgx_r'), now(), jsonb_build_array(jsonb_build_object('bucket', 'condition-photos', 'path', 'bookings/' || id || '/self-pickup/' || gen_random_uuid() || '.jpg')), 'review' from bookings where id = test.dgb('DG-OS');
select app.handover_one_screen(test.id('rt7_adm'), jsonb_build_object('booking', 'DG-OS', 'kind', 'pickup', 'odometer_km', 4900, 'fuel_pct', 50));
select test.eq('one screen after the return: the renter''s waiting pickup photos join, and the pickup report is done',
  (select (c.completed_at is not null) || '/' || (select count(*) from condition_report_photos p where p.condition_report_id = c.id) || '/' || (select status from self_handovers where booking_id = c.booking_id)
     from condition_reports c where c.booking_id = test.dgb('DG-OS') and c.kind = 'pickup'), 'true/1/applied');
select test.eq('one screen after the return: the readings are on the booking and its report, and a second entry never overwrites them',
  (select b.odometer_in_km || '/' || b.fuel_in_pct || '/' || c.odometer_km || '/' || b.status from bookings b join condition_reports c on c.booking_id = b.id and c.kind = 'return' where b.id = test.dgb('DG-OS')), '5000/50/5000/returned');
update program_settings set booking_return_auto_charges = false, statement_fuel_cents_per_eighth = null;
select test.eq('charge emails: every kind of event has its payment line (the sender refuses a missing one)',
  (select count(*) from app_events e where e.code = 'renter_extra_charge' and nullif(app.ntf_payload_base('renter_extra_charge', e, '{}'::jsonb) ->> 'charge_payment_note', '') is null), 0::bigint);

update program_settings p set toll_dispute_first = r.d from test.rt7_df r where r.id = p.id;

-- REQ-1381: a missing reading is chased: the person who did the return for two days, then Fleet, never an Admin; then it ends with no charge
update users set phone = '+14165550187' where id = test.id('rt7_fld');
select test.mk_vehicle('DGCH', 'dgx_o');
select test.mk_booking('A0-CH', 'DGCH', 'dgx_r', test.dgl(-3), test.dgl(0), 'returned', null, 'standard', null, null, test.dgl(0));
insert into condition_reports (id, vehicle_id, booking_id, kind, performed_at, performed_by, details_pending)
values (test.id('rep:A0-CH'), test.id('vehicle:DGCH'), test.dgb('A0-CH'), 'return', now(), test.id('rt7_fld'), true);
select app.raise_task(p_type => 'handover_details', p_title => 'A0-CH', p_booking => test.dgb('A0-CH'), p_related_table => 'condition_reports',
  p_related_id => test.id('rep:A0-CH'), p_dedupe => 'handover_details:' || test.id('rep:A0-CH'));
-- alerts to the person / texts to them / Fleet alerts that name the booking / the To do
create function test.chase(p_day integer, p_hour text) returns text language plpgsql as $$
begin
  perform app.job_handover_chase(test.dgl(p_day, p_hour)::timestamp at time zone 'America/Toronto');
  return (select count(*) from app_events where payload ->> 'rule' = 'handover_unfinished' and payload ->> 'assigned_to' = test.id('rt7_fld')::text)
    || '/' || (select count(*) from phone_outbox where dedupe_key like 'handover_unfinished:' || test.id('rt7_fld') || ':%')
    || '/' || (select count(*) from app_events where payload ->> 'rule' = 'handover_unfinished_fleet' and payload ->> 'alert_body' like '%A0-CH return%')
    || '/' || (select status from tasks where dedupe_key = 'handover_details:' || test.id('rep:A0-CH'));
end $$;
select test.eq('chase: nobody is told at night', test.chase(1, '07:00'), '0/0/0/open');
select test.eq('chase: the person who did the return first, once a day', test.chase(1, '10:00') || '|' || test.chase(1, '11:00'), '1/1/0/open|1/1/0/open');
select test.eq('chase: the alert opens that booking, not a home page', (select payload ->> 'path_staff' from app_events where payload ->> 'rule' = 'handover_unfinished'
  and payload ->> 'assigned_to' = test.id('rt7_fld')::text order by id desc limit 1), '/staff/field/old-photos?booking=A0-CH');
insert into field_jobs (id, kind, booking_id, vehicle_id, assigned_to, scheduled_at, status)
values (test.id('job:A0-CH'), 'return_check_in', test.dgb('A0-CH'), test.id('vehicle:DGCH'), test.id('rt7_fld'), now(), 'scheduled');
select test.eq('chase: a job that is still open is what it opens', app.handover_chase_path(test.id('rt7_fld'), '{A0-CH}'), '/staff/field/jobs/' || test.id('job:A0-CH'));
delete from field_jobs where id = test.id('job:A0-CH');
select test.eq('chase: then Fleet, once a day', test.chase(2, '10:00') || '|' || test.chase(2, '12:00') || '|' || test.chase(3, '10:00'), '1/1/1/open|1/1/1/open|1/1/2/open');
select test.eq('chase: no Admin hears of it', (select count(*) from staff_alert_rules r, lateral app.staff_alert_users(r.rule, '{}'::jsonb) x
  where r.rule like 'handover_unfinished%' and x.audience = 'staff_admin'), 0::bigint);
update condition_reports set performed_by = test.id('rt7_adm') where id = test.id('rep:A0-CH');
select test.eq('chase: an Admin who recorded it is not chased, Fleet is', app.handover_person(test.dgb('A0-CH'), 'return'), null::uuid);
-- the same age, but the readings are in (only photos are missing), or a deposit is still held: those stay open
select test.mk_vehicle('DGC' || n, 'dgx_o') from generate_series(2, 3) n;
select test.mk_booking('A0-C' || n, 'DGC' || n, 'dgx_r', test.dgl(-3), test.dgl(0), 'returned', null, 'standard', null, null, test.dgl(0)) from generate_series(2, 3) n;
update bookings set odometer_out_km = 1000, odometer_in_km = 1100, fuel_out_pct = 100, fuel_in_pct = 100 where booking_number = 'A0-C2';
select test.dg_hold('A0-C3', now() + interval '20 days');
insert into condition_reports (id, vehicle_id, booking_id, kind, performed_at, details_pending)
select test.id('rep:A0-C' || n), test.id('vehicle:DGC' || n), test.dgb('A0-C' || n), 'return', now(), true from generate_series(2, 3) n;
select app.raise_task(p_type => 'handover_details', p_title => 'A0-C' || n, p_booking => test.dgb('A0-C' || n), p_related_table => 'condition_reports',
  p_related_id => test.id('rep:A0-C' || n), p_dedupe => 'handover_details:' || test.id('rep:A0-C' || n)) from generate_series(2, 3) n;
select test.eq('chase: after 7 days it ends', test.chase(8, '10:00'), '1/1/2/cancelled');
select test.eq('chase: not while only photos are missing or the deposit is held',
  (select string_agg(status, '/' order by title) from tasks where title in ('A0-C2', 'A0-C3') and task_type = 'handover_details'), 'open/open');
select test.eq('chase: a long list fits the alert and says how many more', (select bool_and(length(payload ->> 'alert_body') < 240 and payload ->> 'alert_body' ~ ' and [0-9]+ more$')
  from app_events where payload ->> 'rule' = 'handover_unfinished_fleet' and split_part(payload ->> 'alert_title', ' ', 1)::integer > 8), true);
select app.job_recover_charges(test.dgl(8, '10:40')::timestamp at time zone 'America/Toronto');
select test.eq('chase: and it is not asked again and nothing is charged',
  (select count(*) from tasks where booking_id = test.dgb('A0-CH') and task_type = 'return_reading_missing') || '/' ||
  (select count(*) from booking_line_items where booking_id = test.dgb('A0-CH') and charge_type in ('mileage_overage', 'fuel') and voided_at is null), '0/0');

-- REQ-1447 (7830): a deposit waits until 407 trips are known up to the return day; only a read of the account that matches moves it
delete from tasks where task_type = 'toll_statement_missing';
delete from toll_account_checks;
create temp table rt7_c as select app.today() - 40 u;
insert into toll_account_checks (checked_through, note, plates) values ((select u from rt7_c), 'start', (select array_agg(app.norm_plate(plate)) from vehicles where plate is not null));
delete from toll_tickets where kind = 'toll_invoice' and authority like '407%' and app.local_date(occurred_at) > (select u from rt7_c) and amount_line_item_id is null;
create temp table rt7_n as select count(*) n from toll_tickets where kind = 'toll_invoice' and authority like '407%' and app.local_date(occurred_at) between (select u + 1 from rt7_c) and app.today() - 3;
insert into toll_tickets (kind, plate, authority, occurred_at, amount_cents, status, matched_to) select 'toll_invoice', 'NOTOURS1', '407 ETR', ((app.today() - 4) + time '12:00') at time zone 'America/Toronto', 500, 'logged', 'unmatched';
-- a booking with nothing else in the way: returned, reviewed, on a statement
select test.mk_booking('A0-T1', 'DGC3', 'dgx_r', test.dgl(-60), test.dgl(-50), 'returned', null, 'standard', null, null, test.dgl(-50));
select test.dg_hold('A0-T1', now() + interval '20 days');
update deposits set status = 'captured', captured_cents = amount_cents where booking_id = test.dgb('A0-T1');
update payments set status = 'succeeded', kind = 'charge' where id = test.id('hold:A0-T1');   -- money taken: a hold is not refunded (REQ-1547)
select test.dg_statement('A0-T1');
create function test.all407(p text) returns text language sql stable as $$ select coalesce(string_agg(x ->> 'kind', '|'), '-') from jsonb_array_elements(app.deposit_blockers(test.dgb(p))) x $$;
create function test.acct407(p jsonb, p_user text default 'rt7_fin') returns jsonb language sql as $$ select app.toll_account_check(test.id(p_user), jsonb_build_object('place', '407', 'result', 'complete', 'note', 'read', 'plates', (select jsonb_agg(plate) from vehicles where plate is not null)) || p) $$;
create function test.back407(p text, p_on date) returns void language sql as $$ update bookings set checked_in_at = (p_on + time '23:30') at time zone 'America/Toronto' where booking_number = p $$;
select test.back407('A0-T1', (select u from rt7_c));
select test.eq('407 hold: back on the last checked day, late at night: not held', test.all407('A0-T1'), '-');
select test.back407('A0-T1', (select u + 1 from rt7_c));
select test.eq('407 hold: back a day later: held, and nothing else holds it', test.all407('A0-T1'), 'toll_data');
select test.throws('407 hold: Finance cannot ask for its release', $$select app.deposit_release_ask_check(test.dgb('A0-T1'), 100)$$, '407 tolls are checked up to');
select test.throws('407 hold: nor settle it', $$select test.dg_settle('dgx_fin', 'A0-T1', '{"hold_back_cents": 0}')$$, '407 tolls are checked up to');
insert into refunds (id, booking_id, payment_id, amount_cents, reason, status) values (test.id('rt7:dref'), test.dgb('A0-T1'), test.id('hold:A0-T1'), 100, 'other', 'pending_approval');
select test.throws('407 hold: a refund that names the deposit is not approved', $$select app.refund_decide(test.id('dgx_admin'), jsonb_build_object('id', test.id('rt7:dref'), 'approve', true))$$, 'This refund is the deposit');
-- carried to a rental that is still out: the first booking is clear, the deposit is not
update toll_account_checks set checked_through = app.today() where note = 'start';
select test.mk_booking('A0-T2', 'DGC2', 'dgx_r', test.dgl(-2), test.dgl(2), 'on_rent');
insert into deposits (booking_id, amount_cents, method, status, carried_from_deposit_id) select test.dgb('A0-T2'), 100, 'carried_over', 'held', id from deposits where booking_id = test.dgb('A0-T1');
select test.throws('407 hold: nor when it was carried to a rental that is still out', $$update refunds set status = 'approved' where id = test.id('rt7:dref')$$, 'the car is still out');
delete from deposits where booking_id = test.dgb('A0-T2');
update refunds set status = 'approved', approved_by = test.id('dgx_admin') where id = test.id('rt7:dref');
update toll_account_checks set checked_through = (select u from rt7_c) where note = 'start';
insert into payment_processor_details (payment_id, processor, processor_payment_id) values (test.id('hold:A0-T1'), 'airwallex', 'int_rt7') on conflict (payment_id) do update set processor_payment_id = 'int_rt7';
update payments set method = 'card' where id = test.id('hold:A0-T1');
select test.throws('407 hold: ...nor sent when it was approved before', $$select app.refund_issue_begin(test.id('dgx_admin'), test.id('rt7:dref'))$$, 'This refund is the deposit');
delete from refunds where id = test.id('rt7:dref');
select test.throws('407 check: not by other staff', $$select test.acct407('{}', 'rt7_fld')$$, 'Finance or an Admin');
select test.throws('407 check: not without what was read', $$select test.acct407(jsonb_build_object('checked_through', app.today() - 3))$$, 'how many the account shows');
select test.throws('407 check: not up to yesterday: trips show late', $$select test.acct407(jsonb_build_object('checked_through', app.today() - 2, 'trips', 0))$$, 'three days');
select test.throws('407 check: not while the account shows more trips than are on file', $$select test.acct407(jsonb_build_object('checked_through', app.today() - 3, 'trips', (select n + 2 from rt7_n), 'newest_trip_on', app.today() - 4))$$, 'do not match');
select test.throws('407 check: not with another newest trip', $$select test.acct407(jsonb_build_object('checked_through', app.today() - 3, 'trips', (select n + 1 from rt7_n), 'newest_trip_on', app.today() - 30))$$, 'do not match');
select test.eq('407 check: through the tool, the count matches',
  (app.ticket_sweep_record(test.id('rt7_fin'), jsonb_build_object('place', '407', 'result', 'complete', 'note', 'read', 'plates', (select jsonb_agg(plate) from vehicles where plate is not null), 'checked_through', app.today() - 3, 'trips', (select n + 1 from rt7_n), 'newest_trip_on', app.today() - 4)) ->> 'tolls_checked_until'), (app.today() - 3)::text);
select test.eq('407 hold: it lifts by itself', test.all407('A0-T1'), '-');
-- 7871: a car that is not on the account was not checked, whatever the date says
select test.throws('407 check: not without the plates the account lists', $$select test.acct407(jsonb_build_object('checked_through', app.today() - 3, 'trips', 0, 'plates', '[]'::jsonb))$$, 'every plate the account lists');
create temp table rt7_k as select id, plates from toll_account_checks;
update toll_account_checks set plates = array_remove(plates, (select app.norm_plate(v.plate) from bookings b join vehicles v on v.id = b.vehicle_id where b.booking_number = 'A0-T1')) where checked_from is not null;
select test.eq('407 hold: a plate the account did not list is still held', test.all407('A0-T1'), 'toll_data');
select test.ok('407 hold: and it says why', app.booking_tolls_open(test.dgb('A0-T1')) like '407: plate % was not on the account%', app.booking_tolls_open(test.dgb('A0-T1')));
select test.throws('407 plates: when they were put on the account is said', $$select test.acct407('{"result": "plates"}', 'dgx_admin')$$, 'since');
select test.throws('407 plates: not by Finance', $$select test.acct407('{"result": "plates", "all_along": true}')$$, 'An Admin adds plates');
select test.acct407(jsonb_build_object('result', 'plates', 'since', app.today()), 'dgx_admin');
select test.eq('407 plates: put on after the check, so still held', test.all407('A0-T1'), 'toll_data');
select test.acct407(jsonb_build_object('result', 'plates', 'since', (select u + 1 from rt7_c)), 'dgx_admin');
select test.eq('407 plates: on the account all that time: it lifts', test.all407('A0-T1'), '-');
-- a car changed during the rental was driven too: with that one not on the account, the tolls are not known
insert into booking_vehicle_swaps (booking_id, from_vehicle_id, to_vehicle_id, reason, swapped_at) select b.id, test.id('vehicle:DGC2'), b.vehicle_id, 'other', coalesce(b.handed_over_at, b.pickup_at) + interval '1 day' from bookings b where b.booking_number = 'A0-T1';
update toll_account_checks set plates = array_remove(plates, (select app.norm_plate(plate) from vehicles where id = test.id('vehicle:DGC2')));
select test.eq('407 hold: a car changed on the way counts too', test.all407('A0-T1'), 'toll_data');
update booking_vehicle_swaps set swapped_at = now() where booking_id = test.dgb('A0-T1');
select test.eq('407 hold: a car put right on the record after the return does not', test.all407('A0-T1'), '-');
delete from booking_vehicle_swaps where booking_id = test.dgb('A0-T1');
update toll_account_checks c set plates = k.plates from rt7_k k where k.id = c.id;
select test.throws('407 check: Finance cannot take it back', $$select test.acct407('{"result": "void"}')$$, 'An Admin takes');
select test.acct407('{"result": "void"}', 'dgx_admin');
select test.eq('407 check: an Admin can, and the hold is back', test.all407('A0-T1'), 'toll_data');
select test.throws('407 check: the first check stays', $$select test.acct407('{"result": "void"}', 'dgx_admin')$$, 'it stays');
select test.throws('407 check: Finance cannot explain a difference away', $$select test.acct407(jsonb_build_object('checked_through', app.today() - 3, 'trips', 99, 'newest_trip_on', app.today() - 4, 'difference', 'Plates that are not ours'))$$, 'do not match');
select test.acct407(jsonb_build_object('checked_through', app.today() - 3, 'trips', 99, 'newest_trip_on', app.today() - 4, 'difference', 'Plates that are not ours'), 'dgx_admin');
select test.eq('407 check: an Admin can', test.all407('A0-T1'), '-');
select test.acct407('{"result": "void"}', 'dgx_admin');
select test.lives('407 hold: an Admin releases it with the reason, as for every hold', $$select test.dg_settle('dgx_admin', 'A0-T1', '{"hold_back_cents": 0, "override_reason": "The owner checked 407 himself"}')$$);

-- REQ-1230 (7829): an Admin hears once that 407 tolls are not checked; it closes by itself and comes back when it is true again
update deposits set status = 'failed' where booking_id in (select id from bookings where status in ('returned', 'closed'));
create function test.watch407(p_days integer) returns text language plpgsql as $$ begin
  perform app.ticket_watch((select u from rt7_c) + make_interval(days => p_days, hours => 17));
  return (select coalesce(string_agg(queue || ':' || status, ',' order by created_at, status), '-') from tasks where task_type = 'toll_statement_missing'); end $$;
select test.eq('407 missing: not said inside a month', test.watch407(30), '-');
update deposits set status = 'captured', released_cents = 0 where booking_id = test.dgb('A0-T1');
select test.eq('407 missing: sooner when a deposit waits, one Admin To do', test.watch407(30) || ' ' || test.watch407(31), 'admin:open admin:open');
update deposits set status = 'failed' where booking_id = test.dgb('A0-T1');
select test.eq('407 missing: closed when no deposit waits', test.watch407(31), 'admin:done');
select test.eq('407 missing: and back after 35 days', test.watch407(36), 'admin:done,admin:open');
update tasks set status = 'done', completed_at = now(), completion_note = 'Seen' where task_type = 'toll_statement_missing' and status = 'open';
select test.eq('407 missing: not again once an Admin closed it', test.watch407(37), 'admin:done,admin:done');

-- REQ-1554 (8004): our 407 bill from the Airwallex wallet. Off as shipped; every refusal; paid once.
create function test.bill_read(p_no text, p_date text, p_at text, p_total bigint) returns uuid language plpgsql as $$
declare v uuid; begin
  v := (app.toll_read_save(test.id('rt7_fin'), jsonb_build_object('method', 'pdf_text', 'document_id', app.toll_read_document(test.id('rt7_fin'), jsonb_build_object('storage_path', 'tolls/bill/' || p_no || '.pdf', 'mime_type', 'application/pdf', 'title', p_no)) ->> 'id',
    'authority', '407 ETR', 'kind', 'toll_invoice', 'statement_number', p_no, 'account_number', '2000-0000-0001', 'statement_date', p_date, 'due_on', p_date, 'total_cents', p_total,
    'lines', jsonb_build_array(jsonb_build_object('plate', (select plate from vehicles where id = test.id('vehicle:RT7A')), 'occurred_at', p_at, 'amount_cents', 5000, 'confidence', 95)))) ->> 'id')::uuid;
  perform app.toll_read_confirm(test.id('rt7_fin'), jsonb_build_object('read', v));
  return v; end $$;
create function test.bill_set(p_who text, p jsonb, p_aal text default 'aal2') returns jsonb language sql as $$ select public.server_bill_pay_set(test.id(p_who), p_aal, p) $$;
create function test.bill_why(p text default 'b1') returns text language sql as $$ select coalesce(public.server_bill_pay_claim(test.rt7(p)) ->> 'reason', 'sent') $$;
create function test.bill_on(p_item bigint, p_month bigint, p_who text default 'dgx_admin', p_aal text default 'aal2') returns jsonb language sql as $$
  select test.bill_set(p_who, jsonb_build_object('act', 'on', 'read', test.rt7('b1'), 'item_cap_cents', p_item, 'month_cap_cents', p_month), p_aal) $$;
insert into test.rt7 select 'b1', test.bill_read('BP-1', '2040-01-05', '2026-11-20T08:00:00', 5400);
select test.eq('REQ-1554: ships off with no limits, and the deploy itself pays nothing', (select (on_since is null) || ':' || item_cap_cents || ':' || month_cap_cents || ':' || (select count(*) from bill_pay_sends) from bill_pay), 'true:0:0:0');
select test.eq('REQ-1554: off: nothing is sent', test.bill_why() || ':' || coalesce(public.server_bill_pay_due() ->> 'send', '-'), 'Paying 407 bills is switched off:-');
select test.throws('REQ-1554: Finance cannot switch it on', $$select test.bill_on(5400, 9000, 'rt7_fin')$$, 'Only an Admin');
select test.throws('REQ-1554: nor an Admin without two-step sign-in', $$select test.bill_on(5400, 9000, 'dgx_admin', 'aal1')$$, 'two-step');
select test.throws('REQ-1554: nor with no limit', $$select test.bill_on(0, 0)$$, 'bill_pay');
select test.throws('REQ-1554: nor with a limit over $5,000', $$select test.bill_on(500001, 600000)$$, 'item_cap');
select test.bill_on(5399, 9000);
select test.eq('REQ-1554: no payee at Airwallex, an old statement and over the limit are each named', test.bill_why(),
  'Airwallex accepted 407 ETR as the payee; It is new since this was switched on, or an Admin let it go; Within the limit of ' || app.fmt_money(5399) || ' for one');
select test.eq('REQ-1554: the payee is made for the account on the statement', public.server_bill_pay_payee(), '200000000001');
select test.throws('REQ-1554: a payee made for another account is not kept', $$select public.server_bill_pay_payee('ben_x', '999999999')$$, 'account changed');
select public.server_bill_pay_payee('ben_407', '200000000001');
select public.server_bill_pay_payee('ben_2', '200000000001');
select test.eq('REQ-1554: two Admins at once: the first payee stays', (select beneficiary_id from bill_pay), 'ben_407');
select test.bill_on(5400, 9000);
select test.eq('REQ-1554: new limits keep the payee', coalesce(public.server_bill_pay_payee(), '-'), '-');
select test.throws('REQ-1554: letting an old one go names its amount', $$select test.bill_set('dgx_admin', jsonb_build_object('act', 'allow', 'amount_cents', 1, 'read', test.rt7('b1')))$$, 'amount changed');
select test.throws('REQ-1554: and is an Admin''s', $$select test.bill_set('rt7_fin', jsonb_build_object('act', 'allow', 'amount_cents', 5400, 'read', test.rt7('b1')))$$, 'Only an Admin');
select test.bill_set('dgx_admin', jsonb_build_object('act', 'allow', 'read', test.rt7('b1'), 'amount_cents', 5400));
-- each thing that stops it, one at a time and undone
create function test.bill_if(p_sql text) returns text language plpgsql as $$ begin
  execute p_sql; raise exception 'undo %', test.bill_why();
  exception when others then return regexp_replace(sqlerrm, '^undo ', ''); end $$;
-- a bill that was here before: the new copy waits for an Admin, whatever it matches on
create function test.bill_again(p_change text default '') returns text language plpgsql as $$ begin
  delete from bill_pay_allow where read_id is not null;
  update toll_notice_reads set created_at = now() + interval '1 minute' where id = test.rt7('b1');
  execute p_change; raise exception 'undo %', test.bill_why();
  exception when others then return regexp_replace(sqlerrm, '^undo ', ''); end $$;
create function test.bill_old(p_no text, p_day text default '2039-01-01', p_status text default 'confirmed') returns text language sql as $$ select format('update toll_notice_reads set created_at = now() - interval ''40 days'', kind = ''toll_invoice'', authority = ''407 ETR'', statement_date = %L, statement_number = %L, status = %L where id = test.rt7(''r'')', p_day, p_no, p_status) $$;
select test.eq('REQ-1554: a new bill goes with no press; the same number, day or trips seen before do not',
  test.bill_again('select 1') || ', ' || test.bill_again(test.bill_old('bp 1')) || ', ' || test.bill_again(test.bill_old('Z', '2040-01-05')) || ', '
    || test.bill_again(test.bill_old('Z', '2039-01-01', 'discarded') || $$; update toll_notice_read_lines set toll_ticket_id = (select toll_ticket_id from toll_notice_read_lines where read_id = test.rt7('b1')) where id = (select id from toll_notice_read_lines where read_id = test.rt7('r') limit 1)$$),
  'sent' || repeat(', It is new since this was switched on, or an Admin let it go', 3));
select test.eq('REQ-1554: an older statement, uploaded for the first time now, waits', test.bill_again($$update toll_notice_reads set statement_date = app.today() - 1 where id = test.rt7('b1')$$) like '%It is new since%', true);
select test.eq('REQ-1554: one dated on the day of the switch waits too (8055)', test.bill_again($$update toll_notice_reads set statement_date = app.local_date((select on_since from bill_pay)) where id = test.rt7('b1')$$) like '%It is new since%', true);
select test.eq('REQ-1554: another account', test.bill_if($$update toll_notice_reads set account_number = '999999999' where id = test.rt7('b1')$$), 'It is for our own 407 account');
select test.eq('REQ-1554: a changed amount loses the allowance', test.bill_if($$update toll_notice_reads set total_cents = 5300 where id = test.rt7('b1')$$), 'It is new since this was switched on, or an Admin let it go');
select test.eq('REQ-1554: a total that does not add up', test.bill_if($$update toll_notice_reads set charge_hold = '{x}' where id = test.rt7('b1')$$), 'The trips and fees add up to the amount due');
select test.eq('REQ-1554: read by the AI from a photo', test.bill_if($$update toll_notice_reads set method = 'vision' where id = test.rt7('b1')$$), 'A 407 ETR statement, read from its own file');
select test.eq('REQ-1554: a trip in dispute', test.bill_if($$update toll_tickets set dispute_stage = 'filed' where id in (select toll_ticket_id from toll_notice_read_lines where read_id = test.rt7('b1'))$$), 'Nothing on it is in dispute');
select test.eq('REQ-1554: already recorded as paid', test.bill_if($$update toll_tickets set paid_by_company_at = now() where id in (select toll_ticket_id from toll_notice_read_lines where read_id = test.rt7('b1'))$$), 'Nobody recorded it as paid');
select test.eq('REQ-1554: a newer statement', test.bill_if($$select test.bill_read('BP-X', '2040-02-05', '2026-11-21T08:00:00', 5400)$$), 'It is the newest statement');
select test.eq('REQ-1554: over the month', test.bill_if($$insert into bill_pay_sends (read_id, statement_key, status, amount_cents, request_id, approved_by) values (test.rt7('r'), 'OLD', 'done', 3601, 'old', test.id('dgx_admin'))$$) like 'The month stays within%', true);
select test.eq('REQ-1554: the Admin who switched it on has left', test.bill_if($$update users set status = 'suspended' where id = test.id('dgx_admin')$$) like '%not an Admin any more%', true);
select test.eq('REQ-1554: an earlier bill still on its way', test.bill_if($$insert into bill_pay_sends (read_id, statement_key, amount_cents, request_id, approved_by) values (test.rt7('r'), 'OLD', 1, 'old', test.id('dgx_admin'))$$), 'No earlier bill is still on its way');
select test.eq('REQ-1554: an earlier balance in the total, its hold let go by a person', test.bill_if($$update toll_notice_reads set problems = '{"The lines add up to 50.00, the statement says 54.00"}' where id = test.rt7('b1')$$), 'The trips and fees add up to the amount due');
-- it goes, once
create function test.bill_tasks() returns setof text language sql as $$ select distinct 'ticket_pay:' || t.import_batch_id from toll_notice_read_lines l join toll_tickets t on t.id = l.toll_ticket_id where l.read_id = test.rt7('b1') $$;
create function test.bill_todo() returns text language sql as $$ select string_agg(status || ':' || (title like '%do not pay it by hand%'), ',') from tasks where dedupe_key in (select test.bill_tasks()) $$;
create function test.bill_paid() returns text language sql as $$ select (t.paid_by_company_at is not null) || ':' || coalesce(t.payment_reference, '-') from toll_notice_read_lines l join toll_tickets t on t.id = l.toll_ticket_id where l.read_id = test.rt7('b1') $$;
select app.raise_task(p_type => 'ticket_pay', p_queue => 'admin', p_title => 'Pay 407', p_dedupe => k) from test.bill_tasks() k;
select test.eq('REQ-1554: a person who took its To do, or closed it, is paying it by hand', test.bill_if($$update tasks set status = 'in_progress' where dedupe_key in (select test.bill_tasks())$$) || ', ' || test.bill_if($$update tasks set status = 'done', completed_at = now() where dedupe_key in (select test.bill_tasks())$$),
  'Nobody took or closed its To do to pay it by hand, Nobody took or closed its To do to pay it by hand');
select test.eq('REQ-1554: ready', public.server_bill_pay_due() -> 'send' ->> 'amount_cents', '5400');
select test.eq('REQ-1554: every check passes: claimed for the amount due', test.bill_why(), 'sent');
select test.eq('REQ-1554: written down before it is asked', (select amount_cents || ':' || status from bill_pay_sends), '5400:claimed');
select test.eq('REQ-1554: the To do says not to pay it by hand', test.bill_todo(), 'in_progress:true');
select test.eq('REQ-1554: a second claim is refused', test.bill_why() like '%It was never sent before', true);
select test.eq('REQ-1554: so is the same statement read again', test.bill_if($$update bill_pay_sends set read_id = test.rt7('r'), amount_cents = 1, status = 'done'$$) like '%It was never sent before', true);
select test.eq('REQ-1554: and the same trips under another number', test.bill_if($$update toll_notice_read_lines set toll_ticket_id = (select toll_ticket_id from toll_notice_read_lines where read_id = test.rt7('b1')) where id = (select id from toll_notice_read_lines where read_id = test.rt7('r') limit 1);
  update bill_pay_sends set read_id = test.rt7('r'), statement_key = 'OTHER', amount_cents = 1, status = 'done'$$) like '%It was never sent before', true);
update tasks set status = 'cancelled', completed_at = now() where dedupe_key in (select test.bill_tasks());
update toll_tickets set dispute_stage = 'not_disputed' where id in (select toll_ticket_id from toll_notice_read_lines where read_id = test.rt7('b1'));
select app.job_recover_charges('2040-01-06 11:00 America/Toronto');
select test.eq('REQ-1554: no new To do asks a person to pay it while it is being sent', (select count(*) from tasks where dedupe_key in (select test.bill_tasks()) and status <> 'cancelled'), 0::bigint);
update tasks set status = 'in_progress', completed_at = null where dedupe_key in (select test.bill_tasks());
select public.server_bill_pay_watch();
select test.eq('REQ-1554: a fresh one worries nobody', (select count(*) from tasks where dedupe_key like 'bill_pay:%'), 0::bigint);
update bill_pay_sends set created_at = now() - interval '7 hours';
select public.server_bill_pay_watch(), public.server_bill_pay_watch();
select test.eq('REQ-1554: no answer for 6 hours: a person is told once, and it is not given up', (select count(*) || ':' || (select status from bill_pay_sends) from tasks where dedupe_key like 'bill_pay:%'), '1:claimed');
update tasks set status = 'done', completed_at = now() where dedupe_key like 'bill_pay:%';
select public.server_bill_pay_watch();
select test.eq('REQ-1554: nor again once a person closed it', (select count(*) from tasks where dedupe_key like 'bill_pay:%'), 1::bigint);
update tasks set status = 'open', completed_at = null where dedupe_key like 'bill_pay:%';
create function test.bill_hand() returns text language plpgsql as $$ begin
  update toll_tickets set paid_by_company_at = now(), payment_reference = 'by hand' where id in (select toll_ticket_id from toll_notice_read_lines where read_id = test.rt7('b1'));
  perform public.server_bill_pay_result((select id from bill_pay_sends), '{"status": "done", "transfer_id": "tr9"}');
  raise exception '%', (select string_agg(status || ' ' || split_part(title, ': ', 2), ', ' order by created_at, title) from tasks where dedupe_key like 'bill_pay:%');
  exception when raise_exception then return sqlerrm; end $$;
select test.eq('REQ-1554: paid by hand as well: that warning stands, the old question closes', (select string_agg(x, ', ' order by x) from unnest(string_to_array(test.bill_hand(), ', ')) x), 'done no answer from Airwallex yet, open may be paid twice');
select public.server_bill_pay_result((select id from bill_pay_sends), '{"status": "sent", "transfer_id": "tr1"}');
-- its To do also holds a trip of another bill: what is left gets its own To do, for that trip alone
create function test.bill_mixed() returns text language plpgsql as $$ begin
  insert into toll_tickets select (jsonb_populate_record(t, jsonb_build_object('id', gen_random_uuid(), 'occurred_at', t.occurred_at + interval '1 day', 'amount_cents', 777, 'notice_number', null))).*
    from toll_tickets t where t.id = (select toll_ticket_id from toll_notice_read_lines where read_id = test.rt7('b1'));
  perform public.server_bill_pay_result((select id from bill_pay_sends), '{"status": "done"}');
  delete from job_runs where job_name like '%recover_charges%';
  perform app.job_recover_charges('2040-01-06 13:00 America/Toronto');
  raise exception '%', (select string_agg(status || ' ' || title, ' | ' order by created_at, status) from tasks where dedupe_key in (select test.bill_tasks()));
  exception when others then return sqlerrm; end $$;
select test.eq('REQ-1554: trips of another bill in the same To do: asked again for those alone', test.bill_mixed(), 'cancelled Pay 407 | open Pay 407 ETR: 1 toll, $7.77');
select public.server_bill_pay_result((select id from bill_pay_sends), '{"status": "done"}');
select test.eq('REQ-1554: paid: its notices say so and the To do closes', test.bill_paid() || ' ' || split_part(test.bill_todo(), ':', 1), 'true:Airwallex tr1 done');
select test.eq('REQ-1554: a late second answer changes nothing', public.server_bill_pay_result((select id from bill_pay_sends), '{"status": "sent"}') ->> 'ok', 'false');
select public.server_bill_pay_result((select id from bill_pay_sends), '{"status": "failed", "error": "returned"}');
select test.eq('REQ-1554: it came back: not paid any more, a person is told, never sent again',
  test.bill_paid() || ' ' || (select count(*) from tasks where dedupe_key like 'bill_pay:%' and status = 'open') || ' ' || (test.bill_why() like '%It was never sent before'), 'false:- 1 true');
select test.lives('REQ-1554: off needs no second step', $$select test.bill_set('dgx_admin', '{"act": "off"}', 'aal1')$$);
select test.eq('REQ-1554: switching off forgets what an Admin let go', (select count(*) from bill_pay_allow), 0::bigint);
select test.eq('REQ-1554: our account number is not in the activity log', (select count(*) from audit_log where entity_table like 'bill_pay%' and (coalesce(before, '{}')::text || coalesce(after, '{}')::text) like '%200000000001%'), 0::bigint);

-- REQ-1552 (8033): a city ticket paid by a mailed cheque. Off as shipped; every refusal; one cheque per ticket ever.
create function test.city_set(p jsonb, p_who text default 'dgx_admin', p_aal text default 'aal2') returns jsonb language sql as $$ select public.server_city_pay_set(test.id(p_who), p_aal, p) $$;
create function test.city_on(p_item bigint, p_week bigint, p_who text default 'dgx_admin', p_aal text default 'aal2') returns jsonb language sql as $$
  select test.city_set(jsonb_build_object('act', 'on', 'bank_id', 'bank_1', 'bank_last4', '1234', 'item_cap_cents', p_item, 'week_cap_cents', p_week), p_who, p_aal) $$;
create function test.city_why() returns text language sql as $$ select coalesce(public.server_city_pay_claim(test.id('rt7:city')) ->> 'reason', 'sent') $$;
create function test.city_if(p_sql text) returns text language plpgsql as $$
declare v text; begin
  begin execute p_sql; v := test.city_why(); raise exception 'undo' using errcode = 'P0099'; exception when sqlstate 'P0099' then return v; end; end $$;
create function test.city_ticket(p_id uuid, p_no text, p_cents bigint) returns void language sql as $$
  insert into toll_tickets (id, kind, authority, notice_number, plate, vehicle_id, occurred_at, amount_cents, document_id, dispute_stage, due_on, matched_to, booking_id)
  select p_id, 'parking', 'City of Toronto', p_no, plate, id, '2026-11-20 10:00 America/Toronto', p_cents, test.rt7('doc2'), 'not_disputed', app.today() + 30, 'renter',
         (select booking_id from toll_tickets where vehicle_id = test.id('vehicle:RT7A') and booking_id is not null limit 1) from vehicles where id = test.id('vehicle:RT7A') $$;
create function test.city_todo() returns text language sql as $$ select string_agg(status || ':' || (title like '%do not pay it by hand%'), ',') from tasks where dedupe_key = 'ticket_pay:' || test.id('rt7:city') $$;

select test.eq('REQ-1552: ships off with no limits and no cheque', (select (on_since is null) || ':' || item_cap_cents || ':' || week_cap_cents || ':' || (select count(*) from city_pay_sends) from city_pay), 'true:0:0:0');
select test.throws('REQ-1552: Finance cannot switch it on', $$select test.city_on(20000, 60000, 'rt7_fin')$$, 'Only an Admin');
select test.throws('REQ-1552: nor an Admin without two-step sign-in', $$select test.city_on(20000, 60000, 'dgx_admin', 'aal1')$$, 'two-step');
select test.throws('REQ-1552: nor with no limit', $$select test.city_on(0, 0)$$, 'city_pay');
select test.throws('REQ-1552: nor with a limit over $500', $$select test.city_on(50001, 60000)$$, 'item_cap');
select test.throws('REQ-1552: nor with no bank account at PostGrid', $$select test.city_set('{"act": "on", "item_cap_cents": 100, "week_cap_cents": 100}')$$, 'no bank account');
select test.city_ticket(test.id('rt7:city'), 'PQ 123456', 9000);
select test.eq('REQ-1552: off: nothing is sent', test.city_why() || ':' || coalesce(public.server_city_pay_due() ->> 'send', '-'), 'Paying city tickets is switched off:-');
select test.city_on(9000, 20000);
update city_pay set on_since = '2026-11-19 10:00 America/Toronto' where true;
create function test.city_read(p_method text, p_total bigint, p_auto boolean, p_agreed boolean) returns void language plpgsql as $$
declare v uuid; begin
  v := (app.toll_read_save(test.id('rt7_fin'), jsonb_build_object('method', p_method, 'authority', 'City of Toronto', 'kind', 'parking', 'total_cents', p_total, 'lines',
    jsonb_build_array(jsonb_build_object('kind', 'parking', 'notice_number', 'PQ 123456', 'plate', (select plate from vehicles where id = test.id('vehicle:RT7A')), 'occurred_at', '2026-11-20T10:00:00', 'amount_cents', 9000, 'confidence', 95)))) ->> 'id')::uuid;
  update toll_notice_read_lines set toll_ticket_id = test.id('rt7:city'), status = 'checked' where read_id = v;
  update toll_notice_reads set status = 'confirmed' where id = v;
  if p_auto then perform app.heal_audit('toll_read_auto_confirmed', 'toll_notice_reads', v::text, '{}'); end if;
  insert into ticket_intake (source, sha256, read_id, agreed, result, done_at) values ('email', repeat('7', 64), v, p_agreed, 'read', now());
end $$;
select test.eq('REQ-1552: a ticket from before the switch is a person''s', test.city_if($$update toll_tickets set created_at = '2026-11-18' where id = test.id('rt7:city')$$), 'It came after this was switched on');
select test.eq('REQ-1552: a city with no address on file', test.city_if($$update toll_tickets set authority = 'City of Vaughan' where id = test.id('rt7:city')$$), 'The city takes a mailed cheque');
select test.eq('REQ-1552: a private lot with the city in its name', test.city_if($$update toll_tickets set authority = 'Toronto Private Parking Inc' where id = test.id('rt7:city')$$), 'The city takes a mailed cheque');
select test.eq('REQ-1552: each city''s own payee; an old camera order has none', (select string_agg(coalesce(app.city_payee(k, a, d::timestamptz) ->> 'postal', '-'), ' ' order by o) from (values
  (1, 'parking', 'Toronto Police Service', '2026-11-20'), (2, 'camera_offence', 'The City of Toronto', '2026-11-20'), (3, 'camera_offence', 'City of Toronto', '2025-01-10'),
  (4, 'parking', 'The Corporation of the City of Mississauga', '2026-11-20'), (5, 'parking', 'Brampton', '2026-11-20'), (6, 'camera_offence', 'Brampton', '2026-11-20')) x(o, k, a, d)), 'M5W 5W5 M5W 3M2 - L5A 4E3 L6V 2K7 -');
select test.eq('REQ-1552: no violation number', test.city_if($$update toll_tickets set notice_number = null where id = test.id('rt7:city')$$), 'It has a violation number of the city''s own form');
select test.eq('REQ-1552: a number that is not Toronto''s form', test.city_if($$update toll_tickets set notice_number = 'PQ12345' where id = test.id('rt7:city')$$), 'It has a violation number of the city''s own form');
select test.eq('REQ-1552: read once by the AI and confirmed by itself: no cheque', test.city_if($$select test.city_read('vision', 9000, true, false)$$), 'Its number, amount and due date were read twice alike or checked by a person');
select test.eq('REQ-1552: read twice alike, or confirmed by a person: it goes', test.city_if($$select test.city_read('vision', 9000, true, true)$$) || ' ' || test.city_if($$select test.city_read('vision', 9000, false, false)$$), 'sent sent');
select test.eq('REQ-1552: the notice''s own total is another amount', test.city_if($$select test.city_read('vision', 999, true, true)$$), 'Its number, amount and due date were read twice alike or checked by a person');
select test.eq('REQ-1552: a due date before the offence or months away is a misread', test.city_if($$update toll_tickets set due_on = app.today() + 76 where id = test.id('rt7:city')$$), 'Its number, amount and due date were read twice alike or checked by a person');
select test.eq('REQ-1552: an offence from before the switch, logged now, may be paid already', test.city_if($$update toll_tickets set occurred_at = '2026-11-18 10:00 America/Toronto' where id = test.id('rt7:city')$$), 'It came after this was switched on');
select test.eq('REQ-1552: no copy of the notice', test.city_if($$update toll_tickets set document_id = null where id = test.id('rt7:city')$$), 'A copy of the notice is on file');
select test.eq('REQ-1552: not tied to a rental', test.city_if($$update toll_tickets set matched_to = 'unmatched', booking_id = null where id = test.id('rt7:city')$$), 'The plate is our car and the ticket is tied to its rental');
select test.eq('REQ-1552: in dispute', test.city_if($$update toll_tickets set dispute_stage = 'filed' where id = test.id('rt7:city')$$), 'It is not in dispute');
select test.eq('REQ-1552: recorded as paid', test.city_if($$update toll_tickets set paid_by_company_at = now() where id = test.id('rt7:city')$$), 'Nobody recorded it as paid');
select test.eq('REQ-1552: 7 business days left is too close for the mail, 8 is not', test.city_if($$update toll_tickets set due_on = app.add_business_days(app.today(), 7) where id = test.id('rt7:city')$$) || ' | '
  || test.city_if($$update toll_tickets set due_on = app.add_business_days(app.today(), 8) where id = test.id('rt7:city')$$), 'A cheque arrives before the due date (8 business days) | sent');
select test.eq('REQ-1552: no due date read', test.city_if($$update toll_tickets set due_on = null where id = test.id('rt7:city')$$), 'A cheque arrives before the due date (8 business days)');
select test.eq('REQ-1552: one cent over the limit', test.city_if($$update toll_tickets set amount_cents = 9001 where id = test.id('rt7:city')$$), 'Within the limit of $90.00 for one');
select test.eq('REQ-1552: over the week', test.city_if($$select test.city_ticket('00000000-0000-4000-8000-000000155201', 'PQ999999', 11001); insert into city_pay_sends (ticket_id, payee, notice_key, amount_cents, status, approved_by) values ('00000000-0000-4000-8000-000000155201', 'toronto_parking', 'PQ999999', 11001, 'mailed', test.id('dgx_admin'))$$) like 'Seven days stay within $200.00%', true);
select test.eq('REQ-1552: the same number under another spelling is the same ticket', test.city_if($$select test.city_ticket('00000000-0000-4000-8000-000000155202', 'PQ-123456', 1); insert into city_pay_sends (ticket_id, payee, notice_key, amount_cents, status, approved_by) values ('00000000-0000-4000-8000-000000155202', 'toronto_parking', 'PQ123456', 1, 'failed', test.id('dgx_admin'))$$), 'No cheque was ever sent for it');
select test.eq('REQ-1552: the Admin who switched it on has left', test.city_if($$update users set status = 'suspended' where id = test.id('dgx_admin')$$) like '%not an Admin any more%', true);
select app.raise_task(p_type => 'ticket_pay', p_queue => 'admin', p_title => 'Pay ticket PQ 123456', p_related_table => 'toll_tickets', p_related_id => test.id('rt7:city'), p_dedupe => 'ticket_pay:' || test.id('rt7:city'));
select test.eq('REQ-1552: a person took its To do', test.city_if($$update tasks set status = 'in_progress' where dedupe_key = 'ticket_pay:' || test.id('rt7:city')$$), 'Nobody took or closed its To do to pay it by hand');
select test.eq('REQ-1552: ready', (public.server_city_pay_due() ->> 'send')::uuid, test.id('rt7:city'));
select test.eq('REQ-1552: claimed once, its To do says not to pay it, a second claim is refused', test.city_why() || ' ' || test.city_todo() || ' ' || (test.city_why() like '%No cheque was ever sent for it'), 'sent in_progress:true true');
select test.eq('REQ-1552: nobody is asked to pay it meanwhile', app.bill_pay_sending(test.id('rt7:city')), true);
select public.server_city_pay_watch();
select test.eq('REQ-1552: a fresh one worries nobody', (select count(*) from tasks where dedupe_key like 'city_pay:%'), 0::bigint);
update city_pay_sends set created_at = now() - interval '7 hours' where ticket_id = test.id('rt7:city');
select public.server_city_pay_watch(); select public.server_city_pay_watch();
select test.eq('REQ-1552: no answer for 6 hours: a person is told once', (select count(*) from tasks where dedupe_key like 'city_pay:%:stuck:claimed'), 1::bigint);
create function test.city_answer(p jsonb) returns text language sql as $$ select public.server_city_pay_result((select id from city_pay_sends where ticket_id = test.id('rt7:city')), p) ->> 'ok' $$;
create function test.city_failed() returns text language plpgsql as $$
declare v text; begin
  begin
    perform test.city_answer('{"status": "failed", "error": "no funds"}');
    v := test.city_todo() || ' ' || (select count(*) from tasks where dedupe_key like 'city_pay:%:failed') || ' ' || (test.city_why() like '%No cheque was ever sent for it%');
    raise exception 'undo' using errcode = 'P0099'; exception when sqlstate 'P0099' then return v; end; end $$;
select test.eq('REQ-1552: refused: the To do comes back, a person is told, no second cheque', test.city_failed(), 'open:false 1 true');
select test.throws('REQ-1552: nobody records it as paid by hand while the cheque is on its way', $$update toll_tickets set paid_by_company_at = now() where id = test.id('rt7:city')$$, 'on its way');
create function test.city_none(p_aal text) returns text language plpgsql as $$
declare v text; begin
  begin perform test.city_set(jsonb_build_object('act', 'no_cheque', 'ticket', test.id('rt7:city')), 'dgx_admin', p_aal); v := test.city_todo() || ' ' || (test.city_why() like '%No cheque was ever sent for it%');
    raise exception 'undo' using errcode = 'P0099'; exception when sqlstate 'P0099' then return v; end; end $$;
-- 8055: the job can mark the cheque sent between the Admin's look and the change, so the row is held first
create function test.city_held() returns text language plpgsql as $$
declare v uuid := app.city_pay_unanswered(test.id('rt7:city')); begin
  return (select (s.id = v) || ':' || (s.xmax::text::bigint = (txid_current() % 4294967296)) from city_pay_sends s where s.ticket_id = test.id('rt7:city')); end $$;
select test.eq('REQ-1552: "no cheque" holds the row before it looks', test.city_held(), 'true:true');
select test.eq('REQ-1552: and uses that held row', (select p.prosrc like '%v_send := app.city_pay_unanswered(%' and p.prosrc like '%server_city_pay_result(v_send,%' from pg_proc p where p.proname = 'server_city_pay_set'), true);
create function test.city_first() returns text language plpgsql as $$
declare v text; begin
  begin
    update toll_tickets set due_on = app.today() + 60 where id = test.id('rt7:city');
    perform test.city_ticket(('00000000-0000-4000-8000-0000001553' || lpad(g::text, 2, '0'))::uuid, 'PQ7000' || lpad(g::text, 2, '0'), 100) from generate_series(1, 21) g;
    v := public.server_city_pay_view(test.id('dgx_admin')) -> 'tickets' -> 0 ->> 'notice';
    raise exception 'undo' using errcode = 'P0099'; exception when sqlstate 'P0099' then return v; end; end $$;
select test.eq('REQ-1552: a ticket that waits for an Admin is first on a full card', test.city_first(), 'PQ 123456');
create function test.city_late() returns text language plpgsql as $$
declare v text; begin
  begin
    perform test.city_set(jsonb_build_object('act', 'no_cheque', 'ticket', test.id('rt7:city')));
    perform test.city_answer('{"status": "sent", "cheque_id": "cheque_9"}'); perform test.city_answer('{"status": "sent", "cheque_id": "cheque_9"}');
    v := (select status || ':' || cheque_id from city_pay_sends where ticket_id = test.id('rt7:city')) || ' ' || (select count(*) from tasks where dedupe_key like 'city_pay:%:late');
    raise exception 'undo' using errcode = 'P0099'; exception when sqlstate 'P0099' then return v; end; end $$;
select test.eq('REQ-1552: a cheque turns up after "no cheque": an Admin is told once to cancel it', test.city_late(), 'failed:cheque_9 1');
create function test.city_moved() returns boolean language plpgsql as $$
declare v boolean; begin
  begin update toll_tickets set matched_to = 'turo_only' where id = test.id('rt7:city');
    v := public.server_city_pay_view(test.id('dgx_admin')) -> 'tickets' @> '[{"notice": "PQ 123456", "stuck": true}]';
    raise exception 'undo' using errcode = 'P0099'; exception when sqlstate 'P0099' then return v; end; end $$;
select test.eq('REQ-1552: a ticket moved away while its cheque has no answer is still listed', test.city_moved(), true);
select test.throws('REQ-1552: "no cheque in PostGrid" needs two-step sign-in', $$select test.city_none('aal1')$$, 'two-step');
select test.eq('REQ-1552: an Admin says there is no cheque: a person pays it, never a second cheque', test.city_none('aal2'), 'open:false true');
select test.eq('REQ-1552: printed is not paid', test.city_answer('{"status": "sent", "cheque_id": "cheque_1", "cheque_number": "41"}') || (select paid_by_company_at is null from toll_tickets where id = test.id('rt7:city')), 'truetrue');
select test.throws('REQ-1552: a cheque PostGrid confirmed is cancelled there, never by "no cheque"', $$select test.city_none('aal2')$$, 'waits for an answer');
select test.city_answer('{"status": "mailed", "cheque_id": "cheque_1"}');
select test.eq('REQ-1552: mailed: recorded on the ticket with its number, the To do closes', (select payment_reference like 'Cheque 41, mailed 20%' from toll_tickets where id = test.id('rt7:city')) || ' ' || split_part(test.city_todo(), ':', 1), 'true done');
select test.eq('REQ-1552: a late answer changes nothing; a mailed one is asked about once a day', test.city_answer('{"status": "sent"}') || ' ' || jsonb_array_length(public.server_city_pay_due() -> 'open'), 'false 0');
update city_pay_sends set updated_at = now() - interval '21 hours' where ticket_id = test.id('rt7:city');
select test.eq('REQ-1552: the day after', jsonb_array_length(public.server_city_pay_due() -> 'open'), 1);
select test.city_answer('{"status": "failed", "error": "it was cancelled in PostGrid"}');
select test.eq('REQ-1552: cancelled after it was mailed: not paid any more, a person is told', (select paid_by_company_at is null and payment_reference is null from toll_tickets where id = test.id('rt7:city')) || ' '
  || (select count(*) from tasks where dedupe_key like 'city_pay:%:failed' and title like '%cancelled after it was mailed'), 'true 1');
select test.throws('REQ-1552: "no cheque" is only for one that waits for an answer', $$select test.city_none('aal2')$$, 'waits for an answer');
select test.lives('REQ-1552: off needs no second step', $$select test.city_set('{"act": "off"}', 'dgx_admin', 'aal1')$$);
