-- 86: long rentals, part 2 (migration 0148): drafts of a rental or an offer saved as typed, the car held while one is
-- entered, Quick start at pickup (a task to finish it, the readings kept), and the draft closed when the rental is added.
-- Fixtures start with "dr".
select test.suite('86 long rentals 2');
-- 0720 refuses new paper signatures; this file's fixtures signed on paper before it (a superuser session only)
select set_config('app.paper_fixture', 'on', false);

select test.mk_user('dr_admin', 'admin');
select test.mk_user('dr_cs', 'va', 'cs');
select test.mk_renter('dr_renter');

create table test.dr (k text primary key, v jsonb);
grant select on test.dr to authenticated, service_role;
create function test.drv(p text) returns jsonb language sql stable as $$ select v from test.dr where k = p $$;
insert into test.dr select 'car', app.vehicle_add(test.id('dr_admin'), jsonb_build_object('supply_type', 'company', 'vin', '1XFCXDR0000000001',
  'plate', 'DRC001', 'year', 2024, 'make', 'Kia', 'model', 'K5', 'rates', jsonb_build_object('daily', 10000, 'weekend', 10000, 'weekly', 70000, 'monthly', 300000, 'deposit', 30000)));
create function test.drcar() returns uuid language sql stable as $$ select (test.drv('car') ->> 'vehicle_id')::uuid $$;

-- ================================================================ 1. a draft: nothing required
insert into test.dr select 'd0', app.door(test.id('dr_cs'), 'aal2', 'ops_do', 'draft_save', jsonb_build_object('kind', 'rental', 'data', '{}'::jsonb));
select test.ok('an empty draft saves', (test.drv('d0') ->> 'id') is not null);
select test.ok('an empty draft lists what is missing', (test.drv('d0') -> 'missing') ? 'the car');
select test.ok('an empty draft lists the renter missing', (test.drv('d0') -> 'missing') ? 'the renter');
select test.eq('an empty draft holds nothing', (test.drv('d0') ->> 'held')::boolean, false);
select test.throws('a renter cannot save a draft', $$ select app.draft_save(test.id('dr_renter'), '{"data":{}}'::jsonb) $$, '%Staff%');
select test.throws('a draft is a rental or an offer', $$ select app.draft_save(test.id('dr_cs'), '{"kind":"lease","data":{}}'::jsonb) $$, '%rental or an offer%');

-- typed more: the car and the renter; held
insert into test.dr select 'd1', app.door(test.id('dr_cs'), 'aal2', 'ops_do', 'draft_save', jsonb_build_object('id', test.drv('d0') ->> 'id', 'kind', 'rental', 'hold', true,
  'title', 'Dana Draft, Kia K5', 'data', jsonb_build_object('f', jsonb_build_object('vehicle_id', test.drcar(), 'full_name', 'Dana Draft', 'pickup_at', '2026-11-01T10:00', 'return_at', '2026-11-05T10:00'), 'paid_by', 'card')));
select test.eq('the same draft is updated', test.drv('d1') ->> 'id', test.drv('d0') ->> 'id');
select test.eq('the car is held', (test.drv('d1') ->> 'held')::boolean, true);
select test.ok('the hold is about two hours', (test.drv('d1') ->> 'hold_until')::timestamptz between now() + interval '119 minutes' and now() + interval '121 minutes');
select test.eq('the hold is one calendar block on the car', (select count(*) from vehicle_calendar_blocks k where k.vehicle_id = test.drcar() and k.removed_at is null), 1::bigint);
select test.ok('missing: the car is no longer missing', not ((test.drv('d1') -> 'missing') ? 'the car'));
select test.ok('missing: the email still is', (test.drv('d1') -> 'missing') ? 'the renter''s email');
-- saved again: still one block
select app.draft_save(test.id('dr_cs'), jsonb_build_object('id', test.drv('d0') ->> 'id', 'hold', true, 'data', jsonb_build_object('f', jsonb_build_object('vehicle_id', test.drcar()))));
select test.eq('saved again: still one block', (select count(*) from vehicle_calendar_blocks k where k.vehicle_id = test.drcar() and k.removed_at is null), 1::bigint);
-- untick Hold the car: the block goes
select app.draft_save(test.id('dr_cs'), jsonb_build_object('id', test.drv('d0') ->> 'id', 'hold', false, 'data', jsonb_build_object('f', jsonb_build_object('vehicle_id', test.drcar()))));
select test.eq('unticked: the block is removed', (select count(*) from vehicle_calendar_blocks k where k.vehicle_id = test.drcar() and k.removed_at is null), 0::bigint);

-- the list: everyone's, and one's own
select test.eq('the list shows the draft to its author', (select count(*) from jsonb_array_elements(app.door(test.id('dr_cs'), 'aal2', 'ops_read', 'drafts', '{"kind":"rental"}'::jsonb)) e where e ->> 'id' = test.drv('d0') ->> 'id'), 1::bigint);
select test.eq('the list shows it to the admin too', (select count(*) from jsonb_array_elements(app.door(test.id('dr_admin'), 'aal2', 'ops_read', 'drafts', '{}'::jsonb)) e where e ->> 'id' = test.drv('d0') ->> 'id'), 1::bigint);
select test.eq('mine only: not the admin''s list', (select count(*) from jsonb_array_elements(app.door(test.id('dr_admin'), 'aal2', 'ops_read', 'drafts', '{"mine":true}'::jsonb)) e where e ->> 'id' = test.drv('d0') ->> 'id'), 0::bigint);
select test.eq('the list says who', (select e ->> 'mine' from jsonb_array_elements(app.door(test.id('dr_cs'), 'aal2', 'ops_read', 'drafts', '{}'::jsonb)) e where e ->> 'id' = test.drv('d0') ->> 'id'), 'true');
select test.eq('resume: the draft comes back as typed', app.door(test.id('dr_admin'), 'aal2', 'ops_read', 'draft_get', jsonb_build_object('id', test.drv('d0') ->> 'id')) #>> '{data,f,vehicle_id}', test.drcar()::text);
select test.eq('a renter sees no drafts', jsonb_array_length(app.drafts_list(test.id('dr_renter'), '{}'::jsonb)), 0);

-- discarded: gone from the list; saving it again is refused
select app.door(test.id('dr_cs'), 'aal2', 'ops_do', 'draft_close', jsonb_build_object('id', test.drv('d0') ->> 'id', 'status', 'discarded'));
select test.eq('discarded: off the list', (select count(*) from jsonb_array_elements(app.drafts_list(test.id('dr_cs'), '{}'::jsonb)) e where e ->> 'id' = test.drv('d0') ->> 'id'), 0::bigint);
select test.throws('discarded: saving it again is refused', format($$ select app.draft_save(test.id('dr_cs'), '{"id":"%s","data":{}}'::jsonb) $$, test.drv('d0') ->> 'id'), '%discarded%');

-- ================================================================ 2. Quick start at pickup
insert into test.dr select 'q', app.draft_save(test.id('dr_cs'), jsonb_build_object('kind', 'rental', 'quick', true, 'hold', true, 'title', 'Quinn Quick',
  'data', jsonb_build_object('f', jsonb_build_object('vehicle_id', test.drcar(), 'full_name', 'Quinn Quick', 'mobile', '4165550186', 'odometer_out', '12345', 'fuel_out', '75'))));
select test.eq('quick start: the car is held', (test.drv('q') ->> 'held')::boolean, true);
select test.eq('quick start: a task to finish it', (select count(*) from tasks t where t.dedupe_key = 'finish_rental_draft:' || (test.drv('q') ->> 'id') and t.status = 'open'), 1::bigint);
select test.eq('quick start: the task is high priority', (select t.priority::text from tasks t where t.dedupe_key = 'finish_rental_draft:' || (test.drv('q') ->> 'id')), 'high');
select app.draft_save(test.id('dr_cs'), jsonb_build_object('id', test.drv('q') ->> 'id', 'hold', true, 'data', jsonb_build_object('f', jsonb_build_object('vehicle_id', test.drcar(), 'full_name', 'Quinn Quick'))));
select test.eq('saved again: still one task', (select count(*) from tasks t where t.dedupe_key = 'finish_rental_draft:' || (test.drv('q') ->> 'id')), 1::bigint);
select test.eq('saved again: still quick', (select quick from rental_drafts where id = (test.drv('q') ->> 'id')::uuid), true);

-- finished: the rental is added with the readings; the draft, its hold and its task are closed
insert into test.dr select 'qb', app.door(test.id('dr_admin'), 'aal2', 'ops_do', 'manual_rental_create', jsonb_build_object(
  'vehicle_id', test.drcar(), 'pickup_at', date_trunc('hour', now()) - interval '1 hour', 'return_at', date_trunc('hour', now()) + interval '3 days',
  'coverage_option', 3, 'source', 'walk_in', 'sales_choice', 'for_carmacars', 'agreement', 'paper',
  'renter', jsonb_build_object('full_name', 'Quinn Quick', 'email', 'quinn.quick@example.test', 'mobile', '4165550186', 'date_of_birth', '1990-01-01', 'licence_number', 'Q1234-12345-12345'),
  'payment', jsonb_build_object('mode', 'other_way', 'method', 'cash', 'received_on', app.today()),
  'deposit', jsonb_build_object('method', 'cash'),
  'draft_id', test.drv('q') ->> 'id', 'odometer_out_km', 12345, 'fuel_out_pct', 75));
select test.ok('finished: a booking', (test.drv('qb') ->> 'booking_id') is not null);
select test.eq('finished: the odometer at pickup', (select odometer_out_km from bookings where id = (test.drv('qb') ->> 'booking_id')::uuid), 12345);
select test.eq('finished: the fuel at pickup', (select fuel_out_pct::integer from bookings where id = (test.drv('qb') ->> 'booking_id')::uuid), 75);
select test.eq('finished: the draft is done', (select status from rental_drafts where id = (test.drv('q') ->> 'id')::uuid), 'done');
select test.eq('finished: the draft knows its booking', (select booking_id::text from rental_drafts where id = (test.drv('q') ->> 'id')::uuid), test.drv('qb') ->> 'booking_id');
select test.eq('finished: the hold is removed', (select count(*) from vehicle_calendar_blocks k join rental_drafts d on d.hold_block_id = k.id where d.id = (test.drv('q') ->> 'id')::uuid and k.removed_at is null), 0::bigint);
select test.eq('finished: the task is done', (select status::text from tasks t where t.dedupe_key = 'finish_rental_draft:' || (test.drv('q') ->> 'id')), 'done');

-- offers draft too
select test.eq('an offer draft', app.draft_save(test.id('dr_cs'), '{"kind":"offer","data":{"renter_id":"x"}}'::jsonb) ->> 'kind', 'offer');
select test.ok('an offer draft does not ask how it is paid', not ((select e -> 'missing' from jsonb_array_elements(app.drafts_list(test.id('dr_cs'), '{"kind":"offer"}'::jsonb)) e limit 1) ? 'how it is paid'));

-- ================================================================ 3. a long rental's periods, each with its agreement
insert into test.dr select 'car2', app.vehicle_add(test.id('dr_admin'), jsonb_build_object('supply_type', 'company', 'vin', '1XFCXDR0000000002',
  'plate', 'DRC002', 'year', 2024, 'make', 'Kia', 'model', 'K5', 'rates', jsonb_build_object('daily', 10000, 'weekend', 10000, 'weekly', 70000, 'monthly', 300000, 'deposit', 30000)));
-- picked up 28 days ago, 70 days in all: three periods (30, 30, 10)
insert into test.dr select 'long', app.door(test.id('dr_admin'), 'aal2', 'ops_do', 'manual_rental_create', jsonb_build_object(
  'vehicle_id', (test.drv('car2') ->> 'vehicle_id')::uuid, 'pickup_at', date_trunc('hour', now()) - interval '28 days', 'return_at', date_trunc('hour', now()) + interval '42 days',
  'coverage_option', 3, 'source', 'walk_in', 'sales_choice', 'for_carmacars', 'agreement', 'send',
  'renter', jsonb_build_object('full_name', 'Lee Period', 'email', 'lee.period@example.test', 'mobile', '4165550187', 'date_of_birth', '1985-01-01', 'licence_number', 'P1234-12345-12345'),
  'payment', jsonb_build_object('mode', 'other_way', 'method', 'cash', 'received_on', app.today()),
  'deposit', jsonb_build_object('method', 'cash')));
create function test.drlong() returns uuid language sql stable as $$ select (test.drv('long') ->> 'booking_id')::uuid $$;
select test.eq('three periods', (select count(*) from booking_periods where booking_id = test.drlong()), 3::bigint);
select test.eq('the first is covered by the booking''s agreement', (select status from booking_periods where booking_id = test.drlong() and seq = 1), 'issued');
select test.eq('the next is upcoming', (select status from booking_periods where booking_id = test.drlong() and seq = 2), 'upcoming');
select test.eq('the periods add up to what is due', (select sum(amount_cents) from booking_periods where booking_id = test.drlong()), (select renter_due_at_booking_cents from bookings where id = test.drlong()));
select test.eq('the last period is the days left', (select days from booking_periods where booking_id = test.drlong() and seq = 3), 10);
select test.eq('staff see the periods', jsonb_array_length(app.door(test.id('dr_cs'), 'aal2', 'ops_read', 'booking_periods', jsonb_build_object('booking', test.drlong()))), 3);

-- the first agreement, signed (as the site makes it); the period starts in two days: due (three days ahead)
select public.renter_open_agreement(test.drlong(), (select r.user_id from renters r join bookings b on b.renter_id = r.id where b.id = test.drlong()), 'v-test', repeat('a', 64), 'bookings/test/p1.pdf');
update rental_agreements set status = 'completed', renter_signed_at = now(), completed_at = now() where booking_id = test.drlong() and status = 'open';
select test.eq('period 1 signed a moment ago: its signed copy first', (select count(*) from jsonb_array_elements(public.server_periods_due(50)) x where (x ->> 'booking_id')::uuid = test.drlong()), 0::bigint);
update rental_agreements set renter_signed_at = now() - interval '2 days' where booking_id = test.drlong() and renter_signed_at is not null;
select test.ok('period 2 is due', exists (select 1 from jsonb_array_elements(public.server_periods_due(50)) x where x ->> 'booking_id' = test.drlong()::text and (x ->> 'seq')::integer = 2));
select test.ok('period 3 waits for period 2', not exists (select 1 from jsonb_array_elements(public.server_periods_due(50)) x where x ->> 'booking_id' = test.drlong()::text and (x ->> 'seq')::integer = 3));
select test.ok('the jobs flag says there is work', (app.server_jobs_due() ->> 'agreements')::boolean);

-- the site: begin, open as the renter, done
select public.server_period_begin(test.drlong(), 2);
select test.eq('the first period''s agreement is kept as superseded', (select count(*) from rental_agreements where booking_id = test.drlong() and status = 'superseded'), 1::bigint);
select test.ok('the number says the period', (select agreement_number from bookings where id = test.drlong()) like '%-P2');
select test.ok('the agreement facts say the period', (public.server_agreement_facts(test.drlong(), test.id('dr_admin')) #>> '{period,seq}') = '2');
select test.eq('the facts say of how many', (public.server_agreement_facts(test.drlong(), test.id('dr_admin')) #>> '{period,of}'), '3');
select test.lives('the next agreement opens for a booking on its way', format($$ select public.renter_open_agreement(%L, (select r.user_id from renters r join bookings b on b.renter_id = r.id where b.id = %L), 'v-test', %L, 'bookings/test/p2.pdf') $$,
  test.drlong(), test.drlong(), repeat('b', 64)));
select public.server_period_done(test.drlong(), 2, true);
select test.eq('period 2 is issued', (select status from booking_periods where booking_id = test.drlong() and seq = 2), 'issued');
select test.eq('its agreement is open for the renter', (select a.status from booking_periods bp join rental_agreements a on a.id = bp.agreement_id where bp.booking_id = test.drlong() and bp.seq = 2), 'open');
select test.eq('the agreement knows its period', (select a.period_seq from booking_periods bp join rental_agreements a on a.id = bp.agreement_id where bp.booking_id = test.drlong() and bp.seq = 2), 2);
select test.ok('the renter is asked to sign it', exists (select 1 from agreement_auto_runs x where x.booking_id = test.drlong() and x.source = 'period' and x.ok));
select test.ok('period 2 is no longer due', not exists (select 1 from jsonb_array_elements(public.server_periods_due(50)) x where x ->> 'booking_id' = test.drlong()::text and (x ->> 'seq')::integer = 2));
select test.ok('the booking signs like one added by staff', (select app.booking_added_live(b) from bookings b where b.id = test.drlong()));

-- staff send the next one now; three misses make a task
select test.eq('send now: period 3', (app.door(test.id('dr_cs'), 'aal2', 'ops_do', 'period_send_now', jsonb_build_object('booking', test.drlong())) ->> 'seq'), '3');
select test.ok('period 3 is due now', exists (select 1 from jsonb_array_elements(public.server_periods_due(50)) x where x ->> 'booking_id' = test.drlong()::text and (x ->> 'seq')::integer = 3));
select public.server_period_done(test.drlong(), 3, false, 'render failed'), public.server_period_done(test.drlong(), 3, false, 'render failed'), public.server_period_done(test.drlong(), 3, false, 'render failed');
select test.ok('three misses: not due any more', not exists (select 1 from jsonb_array_elements(public.server_periods_due(50)) x where x ->> 'booking_id' = test.drlong()::text and (x ->> 'seq')::integer = 3));
select test.ok('three misses: a task for staff', exists (select 1 from tasks t where t.dedupe_key like 'period_agreement_failed:%' and t.booking_id = test.drlong()));

-- shortened to fit one period: the periods not sent go
update bookings set return_at = pickup_at + interval '40 days', billable_days = 40, km_allowance_total = km_allowance_per_day * 40 where id = test.drlong();
select test.eq('shortened: the period sent stays, the ones not sent go', (select string_agg(seq || ':' || status, ',' order by seq) from booking_periods where booking_id = test.drlong()), '1:issued,2:issued');
select test.eq('a short rental has no periods', (select count(*) from booking_periods bp join bookings b on b.id = bp.booking_id where b.return_at - b.pickup_at < interval '20 days'), 0::bigint);

-- 7786 (REQ-1413): the next period cancels nothing the renter signed, and covers the days nobody signed for
insert into test.dr select 'cargap', app.vehicle_add(test.id('dr_admin'), jsonb_build_object('supply_type', 'company', 'vin', '1XFCXDR0000000009',
  'plate', 'DRC009', 'year', 2024, 'make', 'Kia', 'model', 'K5', 'rates', jsonb_build_object('daily', 10000, 'weekend', 10000, 'weekly', 70000, 'monthly', 300000, 'deposit', 30000)));
insert into test.dr select 'gap', app.door(test.id('dr_admin'), 'aal2', 'ops_do', 'manual_rental_create', jsonb_build_object(
  'vehicle_id', (test.drv('cargap') ->> 'vehicle_id')::uuid, 'pickup_at', date_trunc('hour', now()) - interval '28 days', 'return_at', date_trunc('hour', now()) + interval '42 days',
  'coverage_option', 3, 'source', 'walk_in', 'sales_choice', 'for_carmacars', 'agreement', 'send',
  'renter', jsonb_build_object('full_name', 'Gale Gap', 'email', 'gale.gap@example.test', 'mobile', '4165550188', 'date_of_birth', '1985-01-01', 'licence_number', 'G1234-12345-12345'),
  'payment', jsonb_build_object('mode', 'other_way', 'method', 'cash', 'received_on', app.today()), 'deposit', jsonb_build_object('method', 'cash')));
create function test.drgap() returns uuid language sql stable as $$ select (test.drv('gap') ->> 'booking_id')::uuid $$;
create function test.drgap_open(p text) returns uuid language sql as $$
  select public.renter_open_agreement(test.drgap(), (select r.user_id from renters r join bookings b on b.renter_id = r.id where b.id = test.drgap()), 'v-test', repeat(p, 64), 'bookings/test/gap-' || p || '.pdf') $$;
create function test.drgap_facts(p text) returns text language sql as $$ select public.server_agreement_facts(test.drgap(), test.id('dr_admin')) #>> array['period', p] $$;
select test.drgap_open('1');
select test.eq('nothing signed: today is not covered', app.agreement_signed_for(test.drgap()), false);
select public.server_period_begin(test.drgap(), 2);
select test.eq('unsigned: the next period leaves it open until the new one is made', (select string_agg(status || ':' || period_seq, ',') from rental_agreements where booking_id = test.drgap()), 'open:1');
-- the renter signs it while the new one is being made: its signed copy first (or a day), then period 2 gets its own
begin;
update rental_agreements set status = 'signed', renter_signed_at = now() where booking_id = test.drgap() and status = 'open';
select test.throws('signed a moment ago: its signed copy is filed first', $$ select public.server_period_begin(test.drgap(), 2) $$, '%once that signed copy is filed%');
select (public.server_period_done(test.drgap(), 2, true) ->> 'waits') || ':' || test.drgap_facts('seq') as drwaits \gset
update rental_agreements set renter_signed_at = now() - interval '2 days' where booking_id = test.drgap() and status = 'signed';
select public.server_period_begin(test.drgap(), 2);
select test.drgap_open('9');
select string_agg(status || ':' || covers_from_seq || '-' || period_seq, ',' order by period_seq) as drbetween from rental_agreements where booking_id = test.drgap() \gset
rollback;
select test.eq('signed in between: period 2 waits, and the signed one still prints period 1', :'drwaits', 'true:1');
select test.eq('signed in between: kept for period 1, period 2 gets its own', :'drbetween', 'superseded:1-1,open:2-2');
select test.drgap_open('2');
-- tried again after the renter signed it: that signature stays the period's own
begin;
update rental_agreements set status = 'signed', renter_signed_at = now() where booking_id = test.drgap() and status = 'open';
select public.server_period_begin(test.drgap(), 2);
select status as dragain from rental_agreements where booking_id = test.drgap() and period_seq = 2 \gset
rollback;
select test.eq('begun again: a signature for the same period is not set aside', :'dragain', 'signed');
select public.server_period_done(test.drgap(), 2, true);
-- brought back into period 1 with nothing signed: there is still an agreement to sign, for the days left
begin;
update bookings set return_at = pickup_at + interval '20 days', billable_days = 20, km_allowance_total = km_allowance_per_day * 20 where id = test.drgap();
select (select count(*) from rental_agreements where booking_id = test.drgap() and status = 'open') || ':' || app.booking_added_live(b)
  || ':' || (public.server_agreement_facts(b.id, test.id('dr_admin')) ->> 'period' is null) || ':' || (select amount_cents = b.renter_due_at_booking_cents from booking_periods where booking_id = b.id and seq = 1) as drshort
  from bookings b where b.id = test.drgap() \gset
rollback;
select test.eq('shortened with nothing signed: one open agreement, for the whole rental left, and its price', :'drshort', '1:true:true:true');
select test.eq('unsigned: the new one covers both periods', (select covers_from_seq || '-' || period_seq from rental_agreements where booking_id = test.drgap() and status = 'open'), '1-2');
select test.eq('unsigned: and prints them from the pickup', test.drgap_facts('starts_at')::timestamptz, (select pickup_at from bookings where id = test.drgap()));
select test.eq('unsigned: with the days of both', test.drgap_facts('days'), '60');
select test.eq('unsigned: and the price of both', test.drgap_facts('amount_cents')::bigint, (select sum(amount_cents)::bigint from booking_periods where booking_id = test.drgap() and seq <= 2));
-- the car out: one To do; signed, it closes, and period 3 starts one of its own
update bookings set status = 'on_rent', handed_over_at = pickup_at where id = test.drgap();
select app.job_unsigned_out(), app.job_unsigned_out();
select test.eq('out with nothing signed for today: one To do', (select count(*) from tasks where booking_id = test.drgap() and task_type = 'rental_out_unsigned' and status = 'open'), 1::bigint);
-- REQ-1565 (8025): the newest agreement's link goes out by itself, and customer service follows up; an insurer's rental is left alone
begin;
create function pg_temp.rq1565_at(p_days integer) returns timestamptz language sql as $$ select (date_trunc('day', now() at time zone 'America/Toronto') + make_interval(days => p_days + 3, hours => 12)) at time zone 'America/Toronto' $$;   -- date-safe: noon, from the days of the rental above
create function pg_temp.rq1565_count(p_what text) returns bigint language sql as $$
  select case p_what when 'links' then (select count(*) from app_events e where e.code = 'renter_agreement_ready' and e.entity_id = (select id from rental_agreements where booking_id = test.drgap() and status = 'open'))
                     else (select count(*) from agent_escalations e where e.source_ref like 'sign:r:%@' || (select booking_number from bookings where id = test.drgap()) || ':%') end $$;
delete from app_events where code = 'renter_agreement_ready' and payload ->> 'booking_id' = test.drgap()::text;
update rental_agreement_signers set link_sent_at = null, link_sent_count = 0 where agreement_id in (select id from rental_agreements where booking_id = test.drgap());
insert into users (id, email, full_name) values (test.id('rq1565_cs'), 'cs@rq1565.test', 'Rq Agent'); update agent_roles set user_id = coalesce(user_id, test.id('rq1565_cs')), enabled = true where role = 'cs';
savepoint s; update bookings set do_not_email = true where id = test.drgap();
select app.signing_chase(pg_temp.rq1565_at(0));
rollback to s;   -- past its return
select app.signing_chase((date_trunc('day', return_at at time zone 'America/Toronto') + interval '1 day 12 hours') at time zone 'America/Toronto') from bookings where id = test.drgap();
select (pg_temp.rq1565_count('links'))::text as rq1 \gset
rollback to s; savepoint s; update bookings set insurer_id = (select id from insurers order by id limit 1) where id = test.drgap();
select app.signing_chase(pg_temp.rq1565_at(0));
select ((select b.insurer_id is not null from bookings b where b.id = test.drgap()) || ':' || pg_temp.rq1565_count('links') || ':' || pg_temp.rq1565_count('chases'))::text as rq2 \gset
rollback to s;
select app.emit_event('renter_agreement_ready', 'rental_agreement', (select id from rental_agreements where booking_id = test.drgap() and status = 'open'), jsonb_build_object('booking_id', test.drgap(), 'signer_id', test.id('rq1565_driver')), 'rq1565 a driver');
update app_events set created_at = now() - interval '3 days' where dedupe_key = 'rq1565 a driver';
select app.signing_chase(pg_temp.rq1565_at(0));
update app_events set created_at = pg_temp.rq1565_at(0) where code = 'renter_agreement_ready' and payload ->> 'booking_id' = test.drgap()::text;
select app.signing_chase(pg_temp.rq1565_at(0));
select (pg_temp.rq1565_count('links') || ':' || pg_temp.rq1565_count('chases'))::text as rq3 \gset
select app.signing_chase(pg_temp.rq1565_at(1)), app.signing_chase(pg_temp.rq1565_at(1));
select (pg_temp.rq1565_count('links') || ':' || pg_temp.rq1565_count('chases'))::text as rq4 \gset
update agent_escalations set status = 'done', created_at = pg_temp.rq1565_at(1) where source_ref like 'sign:r:%';
select app.signing_chase(pg_temp.rq1565_at(2));
select (pg_temp.rq1565_count('chases'))::text as rq5 \gset
select app.signing_chase(pg_temp.rq1565_at(3));
select (pg_temp.rq1565_count('chases'))::text as rq6 \gset
rollback;
select test.eq('REQ-1565: a booking marked do not email, or past its return, gets no link by itself', :'rq1', '0');
select test.eq('REQ-1565: a renter whose rental an insurer pays is never sent the link by itself', :'rq2', 'true:0:0');
select test.eq('REQ-1565: out with nothing signed for today: the link goes out, once, whatever went to a driver', :'rq3', '2:0');
select test.eq('REQ-1565: a day later customer service follows up, once', :'rq4', '2:1');
select test.eq('REQ-1565: not again the next day', :'rq5', '1');
select test.eq('REQ-1565: and again two days after the first', :'rq6', '2');
select test.ok('resend an agreement sends a first agreement too', (app.door(test.id('dr_admin'), 'aal2', 'ops_do', 'agreement_resend', jsonb_build_object('booking', test.drgap())) ->> 'sent')::integer = 1);
-- signed by the renter, not countersigned
update rental_agreements set status = 'signed', renter_signed_at = now() where booking_id = test.drgap() and status = 'open';
select test.eq('signed: today and the first period are covered', app.agreement_signed_for(test.drgap()) and app.agreement_signed_for(test.drgap(), now() - interval '20 days'), true);
select test.eq('signed: day 65 is not', app.agreement_signed_for(test.drgap(), now() + interval '37 days'), false);
select test.eq('signed: printed again, it still covers both', test.drgap_facts('from_seq'), '1');
select app.job_unsigned_out();
select test.eq('signed: the To do closes', (select count(*) from tasks where booking_id = test.drgap() and task_type = 'rental_out_unsigned' and status = 'open'), 0::bigint);
update rental_agreements set renter_signed_at = now() - interval '2 days' where booking_id = test.drgap() and status = 'signed';
select public.server_period_begin(test.drgap(), 3);
select test.eq('signed, not countersigned: kept, never cancelled', (select status from rental_agreements where booking_id = test.drgap() and renter_signed_at is not null), 'superseded');
select test.eq('and it still covers today', app.agreement_signed_for(test.drgap()), true);
select test.drgap_open('3');
select public.server_period_done(test.drgap(), 3, true);
select test.eq('the last one covers its own period only', (select covers_from_seq || '-' || period_seq from rental_agreements where booking_id = test.drgap() and status = 'open'), '3-3');
select app.job_unsigned_out(now() + interval '33 days');
select test.eq('in a later period nobody signed for: a new To do', (select count(*) from tasks where booking_id = test.drgap() and task_type = 'rental_out_unsigned' and status = 'open'), 1::bigint);
-- the return moves: the period already sent follows; brought back before it, the unsigned period goes
update bookings set return_at = return_at + interval '4 days', billable_days = billable_days + 4, km_allowance_total = km_allowance_per_day * (billable_days + 4) where id = test.drgap();
select test.eq('a later return: the period already sent ends then too', (select ends_at from booking_periods where booking_id = test.drgap() and seq = 3), (select return_at from bookings where id = test.drgap()));
update bookings set return_at = pickup_at + interval '50 days', billable_days = 50, km_allowance_total = km_allowance_per_day * 50 where id = test.drgap();
select test.eq('an earlier return: the unsigned period goes, the signed ones stay', (select string_agg(seq || ':' || status, ',' order by seq) from booking_periods where booking_id = test.drgap()), '1:issued,2:issued');
select test.eq('its agreement goes with it, and the signed one is the booking''s again', (select string_agg(status || ':' || period_seq, ',' order by period_seq) from rental_agreements where booking_id = test.drgap() and period_seq > 1), 'signed:2,voided:3');
begin;
update rental_agreements set status = 'voided', voided_at = now(), void_reason = 'test' where booking_id = test.drgap() and period_seq < 3;
update rental_agreements set status = 'signed', renter_signed_at = now(), voided_at = null, void_reason = null where booking_id = test.drgap() and period_seq = 3;
select app.agreement_signed_for(b.id, b.return_at - interval '1 hour') as drgone from bookings b where b.id = test.drgap() \gset
rollback;
select test.eq('an agreement for a period that went counts for the last one left', :'drgone', 't');
select test.eq('and the signed one covers up to the return', app.agreement_signed_for(test.drgap(), pickup_at + interval '50 days'), true) from bookings where id = test.drgap();

-- a return moved back into period 2 after period 3 was signed: no false To do when the car is late
begin;
update bookings set return_at = pickup_at + interval '70 days', billable_days = 70, km_allowance_total = km_allowance_per_day * 70 where id = test.drgap();
update rental_agreements set status = 'superseded' where booking_id = test.drgap() and period_seq = 2;
update rental_agreements set status = 'signed', renter_signed_at = now(), voided_at = null, void_reason = null where booking_id = test.drgap() and period_seq = 3;
update booking_periods set status = 'issued' where booking_id = test.drgap() and seq = 3;
update bookings set return_at = pickup_at + interval '50 days', billable_days = 50, km_allowance_total = km_allowance_per_day * 50 where id = test.drgap();
select (select count(*) from booking_periods where booking_id = b.id) || ':' || app.agreement_signed_for(b.id, b.return_at + interval '5 days') as drback from bookings b where b.id = test.drgap() \gset
rollback;
select test.eq('period 3 signed, brought back into period 2: a late return is still covered', :'drback', '3:true');
-- the site sends this renter nothing: staff make the period's agreement on their device
begin;
update bookings set do_not_email = true, pickup_at = pickup_at - interval '5 days', handed_over_at = handed_over_at - interval '5 days', return_at = pickup_at + interval '45 days' where id = test.drgap();
update rental_agreements set status = 'completed', completed_at = now(), period_seq = 1, covers_from_seq = 1 where booking_id = test.drgap() and period_seq = 2 and status = 'signed';
update booking_periods set status = 'upcoming', issued_at = null where booking_id = test.drgap() and seq = 2;
select app.in_person_signing(test.id('dr_admin'), test.drgap()) ->> 'agreement' is null and (public.server_sign_now_prepare(test.drgap(), test.id('dr_admin')) ->> 'period') = '2' as drhand \gset
select public.server_period_begin(test.drgap(), 2);
savepoint q;
update renters set user_id = null where id = (select renter_id from bookings where id = test.drgap());
update app_events set created_at = created_at - interval '2 days' where code = 'renter_agreement_ready' and payload ->> 'booking_id' = test.drgap()::text;
select app.open_rental_agreement(test.drgap(), test.id('dr_admin'), 'v-test', repeat('8', 64), 'bookings/test/gap-8.pdf') as drq \gset
select public.server_period_done(test.drgap(), 2, true);
select count(*) as drquiet from app_events where code = 'renter_agreement_ready' and payload ->> 'signer_role' = 'renter' and payload ->> 'booking_id' = test.drgap()::text and created_at >= now() \gset
rollback to q;
select test.drgap_open('7');
select public.server_period_done(test.drgap(), 2, true);
select :'drhand' || ':' || (app.in_person_signing(test.id('dr_admin'), test.drgap()) #>> '{agreement,status}') || ':' || (public.server_sign_now_prepare(test.drgap(), test.id('dr_admin')) ->> 'ready') as drhand \gset
-- a rental booked on the website: the later period's signature is countersigned, and its signed PDF is queued
update bookings set added_by_staff = false where id = test.drgap();
insert into pdf_jobs (kind, ref, user_id, status) select 'renter_signed_copy', b.id, r.user_id, 'done' from bookings b join renters r on r.id = b.renter_id where b.id = test.drgap() on conflict (kind, ref) do update set status = 'done';
update rental_agreements set status = 'signed', renter_signed_at = now() where booking_id = test.drgap() and status = 'open';
update rental_agreement_signers g set required_before_payment = false from rental_agreements a where a.id = g.agreement_id and a.booking_id = test.drgap() and a.status = 'signed';
select app.manual_agreement_complete(test.drgap()) is not null as drsign \gset
select :'drsign' || ':' || (select status from pdf_jobs where kind = 'renter_signed_copy' and ref = test.drgap()) as drsign \gset
rollback;
select test.eq('and emails nothing to a renter with no account', :'drquiet', '0');
select test.eq('Sign now on this device makes a later period''s agreement', :'drhand', 't:open:true');
select test.eq('a website rental''s later period is countersigned and its signed PDF queued', :'drsign', 't:queued');
-- 7798: an agreement the site makes again after its own correction emails nobody; the renter's next real change does
begin;
update booking_staff_edits set edited_at = edited_at - interval '30 days' where booking_id = test.drgap();
update booking_offers set sent_at = sent_at - interval '30 days' where booking_id = test.drgap();
select id as dragr from rental_agreements where booking_id = test.drgap() order by opened_at desc limit 1 \gset
select app.agreement_kept_quiet(test.drgap(), gen_random_uuid()) as drq1 \gset
select app.log_booking_event(test.drgap(), 'adjusted', null, null, null, 'test', null, 'system', '{"remade_quietly": true}'::jsonb);
select :'drq1' || ':' || app.agreement_kept_quiet(test.drgap(), gen_random_uuid()) as drq1 \gset
rollback;
select test.eq('made again after our own correction: no email', :'drq1', 'f:true');
-- MONEY: a period paid or signed keeps its price; 30 days more for $4,500 are all on the new period
begin;
delete from booking_periods where booking_id = test.drgap();
update payments set status = 'failed' where booking_id = test.drgap();
update rental_agreements set status = 'voided', voided_at = now(), void_reason = 'test' where booking_id = test.drgap();
create function pg_temp.cents() returns text language sql as $$ select string_agg(amount_cents::text, ',' order by seq) from booking_periods where booking_id = test.drgap() and status <> 'cancelled' $$;
update bookings set insurer_share_cents = 0, insurer_hst_cents = 0, total_due_at_booking_cents = 600000, return_at = pickup_at + interval '60 days', billable_days = 60, km_allowance_total = km_allowance_per_day * 60 where id = test.drgap();
select pg_temp.cents() as drm1 \gset
savepoint m;
update bookings set total_due_at_booking_cents = 1050000, return_at = pickup_at + interval '90 days', billable_days = 90, km_allowance_total = km_allowance_per_day * 90 where id = test.drgap();
select pg_temp.cents() as drm2 \gset
rollback to m;
insert into payments (booking_id, renter_id, purpose, kind, method, amount_cents, status, processed_at) select id, renter_id, 'booking_total', 'charge', 'cash', 600000, 'succeeded', now() from bookings where id = test.drgap();
update bookings set total_due_at_booking_cents = 1050000, return_at = pickup_at + interval '90 days', billable_days = 90, km_allowance_total = km_allowance_per_day * 90 where id = test.drgap();
select pg_temp.cents() as drm3, (app.booking_pay_schedule(test.drgap()) ->> 'overdue_count') as drm4 \gset
update bookings set total_due_at_booking_cents = 450000, return_at = pickup_at + interval '45 days', billable_days = 45, km_allowance_total = km_allowance_per_day * 45 where id = test.drgap();
select pg_temp.cents() as drm5 \gset
-- shortened, then longer again: the price signed for or paid comes back
update bookings set total_due_at_booking_cents = 900000, return_at = pickup_at + interval '90 days', billable_days = 90, km_allowance_total = km_allowance_per_day * 90 where id = test.drgap();
select pg_temp.cents() as drm7 \gset
rollback to m;
-- shortened to 20 days for $2,000 and paid, then 60 days for $6,000
update bookings set total_due_at_booking_cents = 200000, return_at = pickup_at + interval '20 days', billable_days = 20, km_allowance_total = km_allowance_per_day * 20 where id = test.drgap();
select pg_temp.cents() as drm9 \gset
insert into payments (booking_id, renter_id, purpose, kind, method, amount_cents, status, processed_at) select id, renter_id, 'booking_total', 'charge', 'cash', 200000, 'succeeded', now() from bookings where id = test.drgap();
update bookings set total_due_at_booking_cents = 600000, return_at = pickup_at + interval '60 days', billable_days = 60, km_allowance_total = km_allowance_per_day * 60 where id = test.drgap();
select :'drm9' || ' ' || pg_temp.cents() as drm9 \gset
rollback to m;
-- 25 days paid $2,500, then 30 more for $3,000
insert into payments (booking_id, renter_id, purpose, kind, method, amount_cents, status, processed_at) select id, renter_id, 'booking_total', 'charge', 'cash', 250000, 'succeeded', now() from bookings where id = test.drgap();
delete from booking_periods where booking_id = test.drgap();
update bookings set total_due_at_booking_cents = 250000, return_at = pickup_at + interval '25 days', billable_days = 25, km_allowance_total = km_allowance_per_day * 25 where id = test.drgap();
delete from booking_periods where booking_id = test.drgap();
update bookings set total_due_at_booking_cents = 550000, return_at = pickup_at + interval '55 days', billable_days = 55, km_allowance_total = km_allowance_per_day * 55 where id = test.drgap();
select pg_temp.cents() as drm8 \gset
rollback to m;
update booking_periods set charge_status = 'charged' where booking_id = test.drgap() and seq = 2;
update bookings set total_due_at_booking_cents = 1050000, return_at = pickup_at + interval '90 days', billable_days = 90, km_allowance_total = km_allowance_per_day * 90 where id = test.drgap();
select pg_temp.cents() as drm6 \gset
rollback;
select test.eq('60 days for $6,000', :'drm1', '300000,300000');
select test.eq('nothing paid or signed: 30 days more share the new price', :'drm2', '350000,350000,350000');
select test.eq('paid: 30 days more for $4,500 are all on the new period', :'drm3', '300000,300000,450000');
select test.eq('and nothing is overdue', coalesce(:'drm4', '0'), '0');
select test.eq('shortened after paying: never more than the rental costs', :'drm5', '300000,150000');
select test.eq('longer again: the price paid comes back', :'drm7', '300000,300000,300000');
select test.eq('a short rental paid, then extended past 30 days: only the new part is asked for', :'drm8', '250000,300000');
select test.eq('shortened to one period, then longer: the price paid for the short one stays', :'drm9', '200000 200000,400000');
select test.eq('a period charged to the card keeps its price', split_part(:'drm6', ',', 2) || ':' || (select sum(x::bigint) from unnest(string_to_array(:'drm6', ',')) x), '300000:1050000');

-- ================================================================ 4. an insurance replacement added by hand (sim item 3)
insert into test.dr select 'car3', app.vehicle_add(test.id('dr_admin'), jsonb_build_object('supply_type', 'company', 'vin', '1XFCXDR0000000003',
  'plate', 'DRC003', 'year', 2024, 'make', 'Kia', 'model', 'K5', 'rates', jsonb_build_object('daily', 10000, 'weekend', 10000, 'weekly', 70000, 'monthly', 300000, 'deposit', 30000)));
create function test.drins(p jsonb) returns jsonb language sql stable as $$
  select jsonb_build_object('vehicle_id', (test.drv('car3') ->> 'vehicle_id')::uuid, 'pickup_at', date_trunc('hour', now()) + interval '1 day', 'return_at', date_trunc('hour', now()) + interval '11 days',
    'coverage_option', 3, 'source', 'insurer', 'sales_choice', 'for_carmacars', 'agreement', 'paper',
    'renter', jsonb_build_object('full_name', 'Ira Insured', 'email', 'ira.insured.' || md5(p::text) || '@example.test', 'mobile', '4165550188', 'date_of_birth', '1980-01-01', 'licence_number', 'I1234-12345-12345'),
    'payment', jsonb_build_object('mode', 'unpaid', 'method', 'insurer'), 'deposit', jsonb_build_object('method', 'cash')) || p $$;
select test.eq('the insurers come with the check', jsonb_typeof(app.door(test.id('dr_cs'), 'aal2', 'ops_read', 'manual_rental_quote', test.drins('{}'::jsonb)) -> 'insurers'), 'array');
select test.throws('paid by the insurer with none chosen: a sentence, not the constraint', $$ select app.door(test.id('dr_admin'), 'aal2', 'ops_do', 'manual_rental_create', test.drins('{"insurance": {"claim_number": "C-1"}}'::jsonb)) $$, '%choose the insurer%');
insert into test.dr select 'ins', app.door(test.id('dr_admin'), 'aal2', 'ops_do', 'manual_rental_create', test.drins(jsonb_build_object('insurance', jsonb_build_object(
  'insurer_name', 'Dr Test Mutual', 'claim_number', 'CLM-77', 'adjuster_name', 'Ada Adjuster', 'adjuster_email', 'ADA@example.test', 'adjuster_phone', '4165550199',
  'authorized_days', 10, 'authorized_daily_rate_cents', 6000, 'authorized_until', (current_date + 11)::text, 'dates_provisional', true, 'pays', 'insurer'))));   -- date-safe: the authorization only has to end after today
create function test.drinsb() returns bookings language sql stable security definer as $$ select * from bookings where id = (test.drv('ins') ->> 'booking_id')::uuid $$;
select test.eq('billed to the insurer', (test.drinsb()).bill_to, 'insurer');
select test.eq('the insurer typed is added to the list', (select name from insurers where id = (test.drinsb()).insurer_id), 'Dr Test Mutual');
select test.eq('the claim', (test.drinsb()).insurer_claim_number, 'CLM-77');
select test.eq('the adjuster''s email', (test.drinsb()).insurer_adjuster_email, 'ada@example.test');
select test.eq('the days authorized', (test.drinsb()).insurer_authorized_days, 10);
select test.eq('provisional', (test.drinsb()).dates_provisional, true);
select test.ok('the insurer pays its share', (test.drinsb()).insurer_share_cents > 0);
select test.ok('the renter owes only the rest', (test.drinsb()).renter_due_at_booking_cents < (test.drinsb()).total_due_at_booking_cents);

-- ================================================================ 5. no false tasks; a price typed by hand kept for new dates (sim items 11, 13)
select test.eq('a rental added underway with its deposit taken keeps no "Deposit not taken"',
  (select count(*) from tasks t where t.booking_id = (test.drv('qb') ->> 'booking_id')::uuid and t.task_type = 'live_rental_deposit' and t.status = 'open'), 0::bigint);
select test.eq('nor the long one (cash deposit)', (select count(*) from tasks t where t.booking_id = test.drlong() and t.task_type = 'live_rental_deposit' and t.status = 'open'), 0::bigint);
select test.ok('the offer screen''s cars carry their type', (select bool_and(c ? 'body_type') from jsonb_array_elements(app.staff_offer_form(test.id('dr_admin'), '{}'::jsonb) -> 'cars') c));
update bookings set custom_price_at = now() where id = (test.drinsb()).id;
select test.eq('new dates keep the typed price in proportion', (app.booking_price_spec((test.drinsb()).id, jsonb_build_object('pickup_at', (test.drinsb()).pickup_at, 'return_at', (test.drinsb()).pickup_at + interval '5 days')) ->> 'rental_charge_cents')::bigint,
  round((test.drinsb()).rental_charge_cents::numeric * 5 / (test.drinsb()).billable_days)::bigint);
select test.ok('recompute still goes back to the rate sheet', (app.booking_price_spec((test.drinsb()).id, jsonb_build_object('pickup_at', (test.drinsb()).pickup_at, 'return_at', (test.drinsb()).pickup_at + interval '5 days', 'recompute_rental', true)) ->> 'rental_charge_cents') is null);

-- ================================================================ 6. two records of one renter, merged
insert into renters (legal_name, email, mobile, date_of_birth) values ('Mia Merge', 'mia.merge@example.test', '416-555-0190', '1991-02-03');
insert into renters (legal_name, email, mobile) values ('Mia Merge', null, '(416) 555 0190');
create function test.mia(p_n integer) returns uuid language sql stable security definer as $$ select id from renters where legal_name = 'Mia Merge' order by email nulls last, created_at limit 1 offset p_n - 1 $$;
update bookings set renter_id = test.mia(2) where id = (test.drinsb()).id;
select test.eq('the duplicate is found by the phone', (select x ->> 'why' from jsonb_array_elements(app.door(test.id('dr_cs'), 'aal2', 'ops_read', 'renter_duplicates', jsonb_build_object('renter', test.mia(1)))) x where (x ->> 'id')::uuid = test.mia(2)), 'same phone');
select test.throws('a renter cannot merge', format($$ select app.renter_merge(test.id('dr_renter'), '{"keep":"%s","merge":"%s"}'::jsonb) $$, test.mia(1), test.mia(2)), '%merge renters%');
insert into test.dr select 'merge', app.door(test.id('dr_cs'), 'aal2', 'ops_do', 'renter_merge', jsonb_build_object('keep', test.mia(1), 'merge', test.mia(2), 'reason', 'Phone booking, then the website'));
select test.eq('the booking moved to the kept record', (test.drinsb()).renter_id, test.mia(1));
select test.eq('the other record points at the kept one', (select merged_into from renters where id = test.mia(2)), test.mia(1));
select test.eq('and is blocked', (select is_blocked from renters where id = test.mia(2)), true);
select test.eq('the merge is in the change history', (select count(*) from renter_edits where renter_id = test.mia(1) and after ? 'merged_from'), 1::bigint);
-- REQ-490 (7982): an offer matched by the email or phone of the closed record goes to the kept one
update renters set created_at = created_at - interval '1 year' where id = test.mia(2);
select test.eq('a match is the record that was kept, also when the closed one is older', (app.renter_match(null, '416-555-0190')).id, test.mia(1));
select test.throws('merged twice: refused', format($$ select app.renter_merge(test.id('dr_cs'), '{"keep":"%s","merge":"%s"}'::jsonb) $$, test.mia(1), test.mia(2)), '%already merged%');

-- ================================================================ 7. each later period charged to the saved card; the delivery priced from the address; the offer's sign-in link
update program_settings set long_rental_autocharge = false;
select test.eq('autocharge off: nothing charged', public.server_period_charge_begin(test.drlong(), 2) ->> 'why', 'off');
update program_settings set long_rental_autocharge = true;
update booking_periods set charge_status = null where booking_id = test.drlong();
select test.ok('autocharge on: no saved card or nothing open, never a charge',
  public.server_period_charge_begin(test.drlong(), 2) ->> 'why' in ('no_card', 'nothing_due'));
select test.ok('the period records why', (select charge_status from booking_periods where booking_id = test.drlong() and seq = 2) in ('no_card', 'nothing_due'));
update program_settings set long_rental_autocharge = false;

select test.eq('the check prices the delivery from the distance',
  (select q #>> '{quote,delivery,pickup,distance_km}' from (select app.manual_rental_quote(test.id('dr_admin'), test.drins('{"pickup_method": "delivered", "pickup_location": {"kind": "delivery", "distance_km": 40}}'::jsonb)) q) x), '40');
insert into test.dr select 'deliv', app.door(test.id('dr_admin'), 'aal2', 'ops_do', 'manual_rental_create', test.drins(jsonb_build_object('pickup_method', 'delivered', 'pickup_place', '1 Test St, Toronto',
  'pickup_location', jsonb_build_object('kind', 'delivery', 'distance_km', 25), 'pickup_at', date_trunc('hour', now()) + interval '30 days', 'return_at', date_trunc('hour', now()) + interval '33 days',
  'payment', jsonb_build_object('mode', 'other_way', 'method', 'cash', 'received_on', app.today()))));
select test.eq('the booking keeps the distance', (select pickup_distance_km::integer from bookings where id = (test.drv('deliv') ->> 'booking_id')::uuid), 25);
select test.eq('and the kind', (select pickup_location_kind from bookings where id = (test.drv('deliv') ->> 'booking_id')::uuid), 'delivery');

select test.ok('a renter who never confirmed the email gets a one-time link in the offer',
  app.offer_continue_link((test.drv('deliv') ->> 'booking_id')::uuid) like '%/continue?t=%'
  or (select u.email_verified_at is not null from bookings b join renters r on r.id = b.renter_id join users u on u.id = r.user_id where b.id = (test.drv('deliv') ->> 'booking_id')::uuid));
-- REQ-1430: that link is the offer email's button; without one the button opens the offer page
create function test.offer_button(p_link text) returns text language sql as $$
  select app.notification_payload('renter_offer_ready', jsonb_populate_record(null::app_events, jsonb_build_object('code', 'renter_offer_ready', 'entity', 'booking', 'entity_id', b.id,
           'payload', jsonb_build_object('booking_id', b.id, 'offer_version', 1) || case when p_link is null then '{}'::jsonb else jsonb_build_object('continue_url', p_link) end)),
         jsonb_build_object('user_id', r.user_id)) ->> 'offer_url'
    from bookings b join renters r on r.id = b.renter_id where b.id = (test.drv('deliv') ->> 'booking_id')::uuid $$;
select test.eq('REQ-1430: the button signs in a renter with no password', test.offer_button('https://example.test/continue?t=abc'), 'https://example.test/continue?t=abc');
select test.ok('REQ-1430: otherwise it opens the offer', test.offer_button(null) like '%/account/bookings/%/offer');
-- the sign-in link only when the email goes to the account's own address; an older link still says its page
create temp table ol as select b.id as booking, b.booking_number, r.id as renter, r.user_id, r.email as renter_email, u.email, u.email_verified_at from bookings b join renters r on r.id = b.renter_id join users u on u.id = r.user_id where b.id = (test.drv('deliv') ->> 'booking_id')::uuid;
update users set email = 'deliv.same@example.test', email_verified_at = null where id = (select user_id from ol);
update renters set email = ' Deliv.Same@example.test' where id = (select renter from ol);
select test.ok('REQ-1430: the same address, other capitals: the link, as a reference', app.offer_continue_link((select booking from ol)) ~ '/continue[?]t=ref-[0-9a-f]{64}$');
-- a text proves the phone, not the email: the offer's text opens the plain page, never the sign-in link or its reference
select app.emit_event('renter_offer_ready', 'booking', booking, jsonb_build_object('booking_id', booking, 'offer_version', 1, 'continue_url', app.offer_continue_link(booking)), 'ol-text') from ol;
select app.process_events(100000);
select test.eq('REQ-1430: the offer email holds the reference, its text the plain offer page',
  (select (o.payload ->> 'offer_url' ~ '/continue[?]t=ref-')::text || '|' || (app.outbox_text_body(o) like '%/account/bookings/' || ol.booking_number || '/offer%')::text || '|' || (app.outbox_text_body(o) ~ 'continue')::text
     from notification_outbox o join ol on ol.booking = o.booking_id join app_events e on e.id = o.event_id where e.dedupe_key = 'ol-text'), 'true|true|false');
select test.eq('REQ-1430: no text holds a sign-in link or its reference', (select count(*) from phone_outbox where body ~ '/continue[?]t='), 0::bigint);
create temp table ol_old as select token from app.continue_links where user_id = (select user_id from ol) order by created_at desc limit 1;
select test.ok('REQ-1430: a second offer makes a new link', app.offer_continue_link((select booking from ol)) is not null);
select test.eq('REQ-1430: the older link signs nobody in and still leads to the offer', (select (x ->> 'ok') || '|' || (x ->> 'next') from (select public.server_capture_continue_open(token) x from ol_old) q),
  'false|/account/bookings/' || (select booking_number from ol) || '/offer');
update renters set email = 'deliv.other@example.test' where id = (select renter from ol);
select test.ok('REQ-1430: another address on the renter record: no sign-in link', app.offer_continue_link((select booking from ol)) is null);
update renters set email = (select renter_email from ol) where id = (select renter from ol);
update users set email = (select email from ol), email_verified_at = (select email_verified_at from ol) where id = (select user_id from ol);
update users set email_verified_at = now() - interval '2 days' where id = (select r.user_id from bookings b join renters r on r.id = b.renter_id where b.id = (test.drv('deliv') ->> 'booking_id')::uuid);
select test.ok('one with a confirmed email gets none', app.offer_continue_link((test.drv('deliv') ->> 'booking_id')::uuid) is null);

-- REQ-490 (7982): the closed record's account still holds the email; an offer for the kept renter stays with the kept renter
insert into users (email, phone, full_name) values ('mia.kept@example.test', '+14165550191', 'Mia Merge'), ('mia.merge@example.test', '+14165550190', 'Mia Merge');
update users set merged_into = (select id from users where email = 'mia.kept@example.test') where email = 'mia.merge@example.test';
update renters set user_id = (select id from users where email = 'mia.merge@example.test') where id = test.mia(2);
update renters set user_id = (select id from users where email = 'mia.kept@example.test') where id = test.mia(1);
insert into test.dr select 'miaoffer', app.door(test.id('dr_admin'), 'aal2', 'ops_do', 'offer_create', jsonb_build_object('renter_id', test.mia(1), 'vehicle_id', test.drcar(),
  'pickup_at', date_trunc('hour', now()) + interval '60 days', 'return_at', date_trunc('hour', now()) + interval '63 days', 'notify', false));
select test.eq('an offer for a renter with two joined accounts is on the kept one', (select renter_id from bookings where id = (test.drv('miaoffer') ->> 'booking_id')::uuid), test.mia(1));
