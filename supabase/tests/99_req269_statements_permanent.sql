-- 99: REQ-269 (migrations 2480, 5611, 5616). The owner statement rules are permanent: one build, on the cutoff day, has the
-- right totals with a hidden booking, an off-calendar insurer rental and a booking added over a clash; the statements are ready
-- on the cutoff day (the job) and Admin is alerted when one is still a draft the day after. Fixtures start with "rq269"; the
-- period is March 2032 (no other suite builds it); every address is example.test.
select test.suite('99 REQ-269 statements permanent: right totals, ready on the cutoff day, draft alert');

select test.mk_user('rq269_admin', 'admin');
select test.mk_owner('rq269_owen');
select test.mk_vehicle('RQ269A', 'rq269_owen', p_enrolled => date '2031-01-01');
select test.mk_renter('rq269_r1', false); select test.mk_renter('rq269_r2', false); select test.mk_renter('rq269_r3', false); select test.mk_renter('rq269_r4', false);
insert into insurers (id, name) values (test.id('insurer:rq269'), 'Rq269 Example Insurance');
update program_settings set owner_hide_insurance_only = true where id = (select id from app.settings());
-- other files pin the cut-off to a day that depends on the date they run: this one needs a fixed day before the payout day
update program_settings set statement_cutoff_day = 7 where id = (select id from app.settings());

-- N: a normal rental
select test.mk_booking('RQ269-N', 'RQ269A', 'rq269_r1', '2032-03-02 10:00', '2032-03-05 10:00', 'closed', 30000);
-- H: an insurance replacement hidden from the owner
select test.mk_booking('RQ269-H', 'RQ269A', 'rq269_r2', '2032-03-06 10:00', '2032-03-09 10:00', 'closed', 30000);
update bookings set bill_to = 'insurer', insurer_id = test.id('insurer:rq269'), owner_visibility = 'until_statement' where id = test.id('booking:RQ269-H');
-- C: an insurer rental that does not block the calendar
select test.mk_booking('RQ269-C', 'RQ269A', 'rq269_r3', '2032-03-10 10:00', '2032-03-13 10:00', 'returned', 0);
select test.mk_line('RQ269-C', 'rental_charge', 36000, false);
update bookings set bill_to = 'insurer', insurer_id = test.id('insurer:rq269'), blocks_calendar = false,
       blocks_calendar_changed_by = test.id('rq269_admin'), blocks_calendar_reason = 'Insurer rental, dates not final' where id = test.id('booking:RQ269-C');
-- K: a renter's booking added over the clash with C's dates: it still counts
select test.mk_booking('RQ269-K', 'RQ269A', 'rq269_r4', '2032-03-11 10:00', '2032-03-12 10:00', 'closed', 15000);

-- the cutoff day, 22:30 Toronto time
create function pg_temp.at(p_local text) returns timestamptz language sql as $$ select p_local::timestamp at time zone 'America/Toronto' $$;
create temp table rq269_cut as select (app.month_start(date '2032-04-01') + ((app.settings()).statement_cutoff_day - 1)) as day;
select test.eq('before the cutoff day nothing is due', app.job_statements_cutoff(pg_temp.at(((select day from rq269_cut) - 1)::text || ' 23:00')), 'not_due');
select test.eq('the cutoff day before 22:00 is too early', app.job_statements_cutoff(pg_temp.at((select day from rq269_cut)::text || ' 21:00')), 'not_due');
select test.eq('the cutoff day from 22:00 builds the statements', app.job_statements_cutoff(pg_temp.at((select day from rq269_cut)::text || ' 22:30')), 'succeeded');
create temp view rq269_st as select * from owner_statements where owner_id = test.id('owner:rq269_owen') and statement_month = date '2032-03-01' and status <> 'void';
select test.eq('the statement for the month is a draft ready for approval', (select status from rq269_st), 'draft');
create function pg_temp.on_st(p text) returns boolean language sql as $$
  select exists (select 1 from owner_statement_lines l where l.owner_statement_id = (select id from rq269_st) and l.booking_id = test.id('booking:' || p)) $$;
select test.eq('the hidden booking and the off-calendar insurer rental are not on it; the normal booking and the clash booking are',
  pg_temp.on_st('RQ269-H') || '/' || pg_temp.on_st('RQ269-C') || '/' || pg_temp.on_st('RQ269-N') || '/' || pg_temp.on_st('RQ269-K'), 'false/false/true/true');
select test.eq('Owner Revenue is the two counted bookings only',
  (select owner_revenue_cents from rq269_st),
  (select sum(owner_revenue_cents)::bigint from booking_splits where booking_id in (test.id('booking:RQ269-N'), test.id('booking:RQ269-K'))));
select test.eq('the job runs once a month', app.job_statements_cutoff(pg_temp.at((select day from rq269_cut)::text || ' 23:30')), 'already_run');
select test.ok('Admin has the To do to approve them', exists (select 1 from tasks where task_type = 'approve_owner_statements' and queue = 'admin' and title like '%March 2032%'));

-- the day after: still a draft, so Admin is alerted (once)
select test.eq('on the cutoff day itself there is no alert', app.job_statements_draft_alert(pg_temp.at((select day from rq269_cut)::text || ' 23:00')), 'not_due');
select test.eq('the day after, a draft still waits: alert', app.job_statements_draft_alert(pg_temp.at(((select day from rq269_cut) + 1)::text || ' 08:30')), 'alerted');
select test.eq('one urgent To do for the month', (select count(*) || '/' || min(priority) from tasks where task_type = 'statements_still_draft' and title like '%March 2032%'), '1/urgent');
select app.job_statements_draft_alert(pg_temp.at(((select day from rq269_cut) + 1)::text || ' 12:00'));
select test.eq('and not a second one', (select count(*) from tasks where task_type = 'statements_still_draft' and title like '%March 2032%'), 1::bigint);
update owner_statements set status = 'approved', approved_by = test.id('rq269_admin'), approved_at = now() where owner_id = test.id('owner:rq269_owen') and statement_month = date '2032-03-01' and status = 'draft';
select test.ok('approved statements raise no more alerts for them: this owner has none still draft',
  not exists (select 1 from owner_statements where owner_id = test.id('owner:rq269_owen') and statement_month = date '2032-03-01' and status = 'draft'));

-- REQ-1026 (migration 6547): an owner still marked lead, with a car that has no Enrollment Date, gets a statement when the car was rented
select test.mk_owner('rq1026_lee');
select test.mk_vehicle('RQ1026A', 'rq1026_lee');
update owners set status = 'lead' where id = test.id('owner:rq1026_lee');
update vehicles set enrollment_date = null where id = test.id('vehicle:RQ1026A');
select test.mk_renter('rq1026_r1', false);
select test.mk_booking('RQ1026-N', 'RQ1026A', 'rq1026_r1', '2032-03-02 10:00', '2032-03-05 10:00', 'closed', 30000);
select test.eq('the draft job runs on its day', app.job_statements_draft(pg_temp.at(((select app.payout_date(date '2032-03-01') - 5)::text || ' 07:00'))), 'succeeded');
select test.ok('a lead owner with a not yet enrolled car, rented in March 2032, has a statement with the booking on it',
  exists (select 1 from owner_statement_lines l join owner_statements s on s.id = l.owner_statement_id
           where s.owner_id = test.id('owner:rq1026_lee') and s.statement_month = date '2032-03-01' and l.booking_id = test.id('booking:RQ1026-N')));

-- REQ-1026: a person with a login and no owner record is made an active owner from the login ([person 1]), once, no email
select test.mk_user('rq1026_bw', 'renter');
select app.req1026_make_owner('rq1026_bw@example.test', '+14165550126', 'Bea', 'Wren');
select app.req1026_make_owner('rq1026_bw@example.test', '+14165550126', 'Bea', 'Wren');
select test.eq('the login became one active owner', (select count(*) || '/' || min(status) from owners where lower(email) = 'rq1026_bw@example.test'), '1/active');
