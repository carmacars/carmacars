-- REQ-617 (5560): the Finance ticket and 407 workflow. A 407 statement and a parking ticket, read into lines as the reader
-- saves them (web/src/features/tolls/parse.test.ts and vision-schema.test.ts cover the extraction), are matched to the
-- booking that had the car; a line no booking had raises an urgent Admin To do at once, closed when a person matches it.
-- Each ticket place opens its pay or lookup page, the 407 link opens the account sign-in, and the deposit reviews give the
-- RIN and the next sweep day. Fixtures start with "rq7".
select test.suite('99 req617 ticket 407');
create table test.rq7 (k text primary key, v uuid);
create or replace function test.rq7(p text) returns uuid language sql stable as $$ select v from test.rq7 where k = p $$;

select test.mk_user('rq7_fin', 'va', 'finance');
select test.mk_user('rq7_admin', 'admin');
select test.mk_user('rq7_fleet', 'va', 'fleet');
select test.mk_owner('rq7_olive');
select test.mk_vehicle('RQ7A', 'rq7_olive');
select test.mk_renter('rq7_rana');
select test.mk_booking('RQ7-1', 'RQ7A', 'rq7_rana', '2026-11-02 10:00', '2026-11-04 10:00', 'closed');
create table test.rq7_set as select id, company_rin as rin, deposit_review_required as req from program_settings;

-- ---------------------------------------------------------------- a 407 statement and a ticket, matched
insert into test.rq7 select 'doc', (app.toll_read_document(test.id('rq7_fin'), jsonb_build_object('storage_path', 'tolls/2026/rq7-statement.pdf', 'mime_type', 'application/pdf', 'title', 'rq7 Statement.pdf')) ->> 'id')::uuid;
insert into test.rq7 select 'r', (app.toll_read_save(test.id('rq7_fin'), jsonb_build_object(
  'method', 'pdf_text', 'document_id', test.rq7('doc'), 'file_name', 'rq7 Statement.pdf', 'mime_type', 'application/pdf', 'authority', '407 ETR', 'kind', 'toll_invoice',
  'statement_number', 'ST-RQ7', 'statement_date', '2026-11-18', 'due_on', '2026-12-08',
  'lines', jsonb_build_array(
     jsonb_build_object('plate', (select plate from vehicles where id = test.id('vehicle:RQ7A')), 'occurred_at', '2026-11-03T08:15:00', 'amount_cents', 2658, 'fees_cents', 525, 'entry', 'Hwy 427', 'exit', 'Brock Rd', 'confidence', 95),
     jsonb_build_object('plate', (select plate from vehicles where id = test.id('vehicle:RQ7A')), 'occurred_at', '2026-11-09T14:00:00', 'amount_cents', 900, 'fees_cents', 100, 'confidence', 95)))) ->> 'id')::uuid;
select app.toll_read_confirm(test.id('rq7_fin'), jsonb_build_object('read', test.rq7('r'), 'charge', false));

insert into test.rq7 select 'tdoc', (app.toll_read_document(test.id('rq7_fin'), jsonb_build_object('storage_path', 'tolls/2026/rq7-ticket.jpg', 'mime_type', 'image/jpeg', 'title', 'rq7 ticket.jpg')) ->> 'id')::uuid;
insert into test.rq7 select 't', (app.toll_read_save(test.id('rq7_fin'), jsonb_build_object(
  'method', 'vision', 'document_id', test.rq7('tdoc'), 'file_name', 'rq7 ticket.jpg', 'mime_type', 'image/jpeg', 'authority', 'City of Toronto', 'kind', 'parking',
  'lines', jsonb_build_array(
     jsonb_build_object('kind', 'parking', 'notice_number', 'PV-RQ7-1', 'plate', (select plate from vehicles where id = test.id('vehicle:RQ7A')), 'occurred_at', '2026-11-03T13:20:00', 'amount_cents', 3000, 'place', 'Queen St W', 'confidence', 95)))) ->> 'id')::uuid;
select app.toll_read_confirm(test.id('rq7_fin'), jsonb_build_object('read', test.rq7('t'), 'charge', false));

select test.eq('match: the 407 trip inside RQ7-1 and the parking ticket go to RQ7-1; the trip a week later matches nobody',
  (select string_agg(r.k || l.line_no || ':' || t.matched_to || ':' || coalesce((select booking_number from bookings b where b.id = t.booking_id), '-'), ' ' order by r.k, l.line_no)
     from (values ('407-', test.rq7('r')), ('ticket-', test.rq7('t'))) r(k, id) join toll_notice_read_lines l on l.read_id = r.id join toll_tickets t on t.id = l.toll_ticket_id),
  '407-1:renter:RQ7-1 407-2:unmatched:- ticket-1:renter:RQ7-1');
insert into test.rq7 select 'none', t.id from toll_notice_read_lines l join toll_tickets t on t.id = l.toll_ticket_id where l.read_id = test.rq7('r') and l.line_no = 2;

select test.eq('no booking: an urgent Admin To do at once, one only',
  (select string_agg(k.queue || ':' || k.priority || ':' || k.status, ' ') from tasks k where k.task_type = 'toll_no_booking' and k.related_id = test.rq7('none')), 'admin:urgent:open');
select test.eq('no booking: the title says urgent, the kind and the plate',
  (select k.title like 'Urgent: A toll for plate % matches no booking' from tasks k where k.task_type = 'toll_no_booking' and k.related_id = test.rq7('none')), true);
select test.eq('matched: nothing urgent for the lines a booking had',
  (select count(*) from tasks k join toll_notice_read_lines l on l.toll_ticket_id = k.related_id where k.task_type = 'toll_no_booking' and l.read_id in (test.rq7('r'), test.rq7('t')) and k.related_id <> test.rq7('none')), 0::bigint);
select app.run_toll_match(test.rq7('none'), test.id('rq7_fin'));
select test.eq('no booking: running the match again raises no second To do', (select count(*) from tasks k where k.task_type = 'toll_no_booking' and k.related_id = test.rq7('none')), 1::bigint);
select app.apply_toll_match(test.rq7('none'), jsonb_build_object('kind', 'renter', 'booking_id', test.id('booking:RQ7-1')), test.id('rq7_admin'), 'manual');
select test.eq('no booking: a person matches it, the urgent To do closes', (select status from tasks k where k.task_type = 'toll_no_booking' and k.related_id = test.rq7('none')), 'done');

-- ---------------------------------------------------------------- the links, the RIN and the next sweep
select test.eq('places: every place opens a page, not a home page (Ajax has no pay page found yet)',
  (select string_agg(p ->> 'key', ',') from program_settings s cross join jsonb_array_elements(s.deposit_review_ticket_places) p
    where s.id = (select id from program_settings order by effective_from desc limit 1) and p ->> 'url' ~ '^https://[^/]+/?$'), 'ajax');
select test.eq('places: Toronto cameras, Milton and Newmarket added',
  (select count(*) from program_settings s cross join jsonb_array_elements(s.deposit_review_ticket_places) p
    where s.id = (select id from program_settings order by effective_from desc limit 1) and p ->> 'key' in ('toronto_cameras', 'milton', 'newmarket')), 3::bigint);
select test.eq('407: the link opens the account sign-in', (app.settings()).deposit_review_toll_url, 'https://www.407etr.com/myaccount/auth/login?locale=en');

update program_settings set company_rin = null;
select test.eq('rin: none set, the page gets null', app.drr_list(test.id('rq7_fin'), '{"view": "sweep"}') -> 'rin', 'null'::jsonb);
update program_settings set company_rin = 'RQ7-TEST-RIN';
select test.eq('rin: Finance gets it on the list and on a booking''s review',
  (app.drr_list(test.id('rq7_fin'), '{"view": "sweep"}') ->> 'rin') || '|' || (app.drr_view(test.id('rq7_fin'), jsonb_build_object('booking', test.id('booking:RQ7-1'))) ->> 'rin'), 'RQ7-TEST-RIN|RQ7-TEST-RIN');
select test.eq('rin: Fleet opens the same pages without it', app.drr_list(test.id('rq7_fleet'), '{"view": "sweep"}') -> 'rin', 'null'::jsonb);
-- the deposit review is on for the sweep (the base data leaves it off)
update program_settings set deposit_review_required = true;
select test.eq('next sweep: a sweep day, today or within the week',
  (select d between app.local_date(now()) and app.local_date(now()) + 7
          and (array['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'])[extract(isodow from d)::integer] = any (string_to_array((app.settings()).deposit_review_sweep_days, ','))
     from (select (app.drr_list(test.id('rq7_fin'), '{"view": "sweep"}') ->> 'next_sweep_on')::date d) x), true);
insert into deposit_review_sweeps (run_on, since, plates) values ('2030-01-07', null, '[]'::jsonb);
select test.eq('next sweep: a day already swept is skipped', app.drr_next_sweep('2030-01-07 12:00 America/Toronto'::timestamptz) is not null and app.drr_next_sweep('2030-01-07 12:00 America/Toronto'::timestamptz) <> '2030-01-07'::date, true);
delete from deposit_review_sweeps where run_on = '2030-01-07';

update program_settings p set company_rin = r.rin, deposit_review_required = r.req from test.rq7_set r where r.id = p.id;
