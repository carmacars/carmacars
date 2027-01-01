-- 99: release 35 part K, second batch (migrations 1066 to 1068): the same rate when a booking gets longer, a fixed amount per
-- plan payment, the location of in-person applicants and hires, field calls before the townhall, the townhall's day,
-- attendance and per-person tiles, and the live map's celebrations. Fixtures "r35m"; example.test only.
select test.suite('99 r35k rates, plans, location, townhall');
grant usage on schema test to service_role;

select test.mk_user('r35m_admin', 'admin');
select test.mk_user('r35m_fleet', 'va', 'fleet');
select test.mk_user('r35m_cs', 'va', 'cs');
select test.mk_user('r35m_sales', 'va', 'sales');
select test.mk_owner('r35m_o');
select test.mk_vehicle('R35MA', 'r35m_o', 'managed', 45000, 2500, 3500, date '2026-08-01');
select test.mk_renter('r35m_r');
create function test.r35m(p_who text, p_call text, p_name text, p jsonb default '{}') returns jsonb language sql as $$ select public.door(test.id(p_who), null, p_call, p_name, p) $$;

-- ================================================================ 1. the same rate (item 10)
-- a week at $525.45 with a $70 Protection Plan for the trip, confirmed
select test.mk_booking('CC-R35M1', 'R35MA', 'r35m_r', to_char(now() at time zone 'America/Toronto' + interval '10 days', 'YYYY-MM-DD 10:00'),
  to_char(now() at time zone 'America/Toronto' + interval '17 days', 'YYYY-MM-DD 10:00'), 'confirmed', 52545);
update booking_line_items set payment_id = null where booking_id = test.id('booking:CC-R35M1');
select test.mk_line('CC-R35M1', 'coverage_sold', 7000, false);
update booking_line_items set payment_id = null where booking_id = test.id('booking:CC-R35M1');
select test.mk_line('CC-R35M1', 'delivery', 5000, false);
update booking_line_items set payment_id = null where booking_id = test.id('booking:CC-R35M1');
select test.eq('the per-trip fees that scale: the Protection Plan, never delivery', (select string_agg(charge_type || '=' || amount_cents, ',') from app.booking_per_trip_fees(test.id('booking:CC-R35M1'))), 'coverage_sold=7000');
select test.eq('the booked rental per day', round(app.booking_rental_per_day(test.id('booking:CC-R35M1'))), 7506::numeric);
select test.eq('an extension never lowers the rate: the offer''s discount is a Program setting, 0% by default',
  (select column_default from information_schema.columns where table_name = 'program_settings' and column_name = 'extension_discount_bps'), '0');
-- (another file may have set it to test the setting: the default again)
update program_settings set extension_discount_bps = 0 where id = (app.settings()).id;
-- 1201 replaced this rule: an extension costs the booked period's all-in price a day ($525.45 + $70, not the $50 delivery (7906), with
-- HST, over 7 days), in one line, HST included, nothing off
select test.ok('an extension of 7 days: the booked period''s all-in price again without the delivery ($672.86), one line, nothing off',
  (select (v ->> 'all_in')::boolean and (v ->> 'total_cents')::bigint = 67286 and (v ->> 'discount_bps')::int = 0
          and jsonb_array_length(v -> 'lines') = 1 and (v ->> 'fees_difference_cents')::bigint = 0
     from app.preview_extension(test.id('booking:CC-R35M1'), (select return_at + interval '7 days' from bookings where booking_number = 'CC-R35M1')) v));
select test.ok('delivery is never added again on an extension',
  not exists (select 1 from jsonb_array_elements(app.preview_extension(test.id('booking:CC-R35M1'), (select return_at + interval '7 days' from bookings where booking_number = 'CC-R35M1')) -> 'lines') l
               where l ->> 'charge_type' = 'delivery'));

-- Edit dates: a week made two weeks (1201: the all-in price a day; 1066 kept the week's rate and doubled the Protection Plan)
select test.mk_booking('CC-R35M3', 'R35MA', 'r35m_r', to_char(now() at time zone 'America/Toronto' + interval '120 days', 'YYYY-MM-DD 10:00'),
  to_char(now() at time zone 'America/Toronto' + interval '127 days', 'YYYY-MM-DD 10:00'), 'confirmed', 52545);
-- a booking made from a request with the Protection Plan priced for the trip ($70), so its pricing owns the line
update bookings set request_details = '{}'::jsonb, coverage_option = 3, coverage_confirmed_at = now() where id = test.id('booking:CC-R35M3');
insert into booking_fee_terms (booking_id, fee_type_code, amount_cents, source, override_by, override_reason) values (test.id('booking:CC-R35M3'), 'coverage_sold', 7000, 'booking', test.id('r35m_admin'), 'Priced on the offer');
select app.sync_booking_price(test.id('booking:CC-R35M3'));
select test.r35m('r35m_admin', 'ops_do', 'booking_staff_edit', jsonb_build_object('booking', 'CC-R35M3', 'changes', jsonb_build_object('return_at',
  (select return_at + interval '7 days' from bookings where booking_number = 'CC-R35M3'))));
select test.eq('Edit dates (1201): a week made two weeks costs twice the all-in week; the per-trip Protection Plan stays as booked',
  (select total_due_at_booking_cents from bookings where id = test.id('booking:CC-R35M3')) || '/' || (select sum(amount_cents) from booking_line_items where booking_id = test.id('booking:CC-R35M3') and charge_type = 'coverage_sold' and voided_at is null),
  '134572/7000');
select test.ok('the booking history says so', exists (select 1 from booking_events where booking_id = test.id('booking:CC-R35M3') and note like '%all-in price a day%'));

-- ================================================================ 2. a fixed amount per plan payment (item 13)
select test.mk_booking('CC-R35M2', 'R35MA', 'r35m_r', to_char(now() at time zone 'America/Toronto' + interval '40 days', 'YYYY-MM-DD 10:00'),
  to_char(now() at time zone 'America/Toronto' + interval '96 days', 'YYYY-MM-DD 10:00'), 'confirmed', 548496);
create temp table r35m_tot as select total_due_at_booking_cents t from bookings where id = test.id('booking:CC-R35M2');
grant select on r35m_tot to public;
select test.throws('only an Admin sets a fixed amount', format($$select test.r35m('r35m_cs', 'ops_do', 'booking_pay_every', %L)$$,
  jsonb_build_object('booking', test.id('booking:CC-R35M2'), 'pay_every', 'biweekly', 'fixed_cents', 155000)), 'Only an Admin');
select test.r35m('r35m_admin', 'ops_do', 'booking_pay_every', jsonb_build_object('booking', test.id('booking:CC-R35M2'), 'pay_every', 'biweekly', 'fixed_cents', 155000));
select test.eq('every 2 weeks at exactly $1,550.00, the last the remainder; the total unchanged',
  (select string_agg(x ->> 'cents', ',' order by (x ->> 'seq')::int) || '/' || max((x ->> 'through_cents')::bigint) from jsonb_array_elements(app.booking_pay_schedule(test.id('booking:CC-R35M2')) -> 'schedule') x),
  '155000,155000,155000,' || ((select t from r35m_tot) - 465000) || '/' || (select t from r35m_tot));
select test.eq('the total never changes', (select total_due_at_booking_cents from bookings where id = test.id('booking:CC-R35M2')), (select t from r35m_tot));

-- ================================================================ 3. the location of in-person applicants (item 14)
select test.eq('abroad: told in person needs the Toronto area, sent to Remote Sales',
  public.server_hiring_apply(jsonb_build_object('role', 'sales-in-person', 'full_name', 'R35m Abroad', 'email', 'r35m_abroad@example.test', 'phone', '+639171234567',
    'location_city', 'Manila', 'location_country', 'PH'), null) ->> 'remote_slug', 'sales-remote');
select test.ok('and no in-person application is taken', not exists (select 1 from job_applications where email = 'r35m_abroad@example.test'));
select test.eq('a Canadian city the site cannot place: taken and flagged unknown', app.in_person_area('Vancouver', 'CA'), 'unknown');
select test.eq('any country but Canada: outside', app.in_person_area('Buffalo', 'US'), 'outside');
select test.eq('a GTA city: inside', app.in_person_area('Mississauga', 'CA'), 'inside');
select test.eq('no city: asked for', public.server_hiring_apply(jsonb_build_object('role', 'sales-in-person', 'full_name', 'R35m Nocity', 'email', 'r35m_nocity@example.test', 'phone', '4165550100', 'location_city', '', 'location_country', 'CA'), null) ->> 'error', 'invalid');
insert into job_applications (id, role_id, full_name, email, phone, status, location_city, location_country, ip_country, phone_country)
values (test.id('r35m_app_flag'), (select id from hiring_roles where slug = 'sales-in-person'), 'R35m Flagged', 'r35m_flag@example.test', '+639171234568', 'interviewed', 'Toronto', 'CA', 'PH', 'PH');
select test.eq('Admin sees the mismatch and Move to Remote Sales', (select (r ->> 'location_mismatch') || '/' || (r ->> 'move_remote') from app.hiring_app_row((select a from job_applications a where id = test.id('r35m_app_flag'))) r), 'true/true');
select test.eq('the Hire form chooses Sales remote for them', test.r35m('r35m_admin', 'admin_read', 'hire_preview', jsonb_build_object('id', test.id('r35m_app_flag'))) ->> 'function', 'sales_remote');
select test.eq('Move to Remote Sales: referred with the email', test.r35m('r35m_admin', 'admin_do', 'hiring_move_remote', jsonb_build_object('id', test.id('r35m_app_flag'))) ->> 'status', 'referred');
select test.eq('a Sales hire abroad works remote', test.r35m('r35m_sales', 'ops_do', 'staff_location_save', '{"city": "Cebu", "country": "PH"}') ->> 'sales_work_mode', 'remote');
select test.eq('a Sales hire in the GTA keeps the mode they were hired in', test.r35m('r35m_sales', 'ops_do', 'staff_location_save', '{"city": "Brampton", "country": "CA"}') ->> 'sales_work_mode', 'remote');
select test.ok('Welcome asks where they live', (select s ? 'location' from jsonb_array_elements(app.staff_welcome(test.id('r35m_sales')) -> 'steps') s where s ->> 'key' = 'profile'));

-- ================================================================ 4. field calls before the townhall (item 15)
-- the time is the owner's setting (18:30 since 5072, Nov 25): read from program_settings, never hard-coded here
select test.eq('the townhall follows its settings: the configured weekday and time, Toronto, every week',
  extract(isodow from app.townhall_next(now()) at time zone 'America/Toronto') || ' ' || to_char(app.townhall_next(now()) at time zone 'America/Toronto', 'HH24:MI'),
  (app.settings()).townhall_weekday || ' ' || to_char((app.settings()).townhall_time::time, 'HH24:MI'));
select test.ok('the next one is the coming Wednesday (or today''s, until it is over)', app.townhall_next(now()) between now() - interval '2 hours' and now() + interval '7 days');
-- the slots open more than 2 hours ahead: a Wednesday 3 days or more away when today is too close
update program_settings set townhall_weekday = case when app.townhall_next(now()) < now() + interval '1 day' then extract(isodow from app.today() + 3)::int else 3 end;
-- field-call days other files or 5072 made for that date (at another townhall time) are not this suite's: only the day
-- this call makes is checked (a 99_ file never depends on another's data, REQ-117)
delete from interview_slots s using interview_days d where s.day_id = d.id and d.note like 'Field calls in the hour before the weekly townhall%'
   and d.day = app.local_date(app.townhall_next(now())) and not exists (select 1 from job_applications a where a.slot_id = s.id);
delete from interview_days d where d.note like 'Field calls in the hour before the weekly townhall%' and d.day = app.local_date(app.townhall_next(now()))
   and not exists (select 1 from interview_slots s where s.day_id = d.id);
select app.townhall_field_slots(now());
select test.eq('the townhall day''s field calls: the hour before the configured townhall time', (select to_char(min(s.starts_at) at time zone 'America/Toronto', 'HH24:MI') || '-' || to_char(max(s.ends_at) at time zone 'America/Toronto', 'HH24:MI')
  from interview_slots s join interview_days d on d.id = s.day_id where d.note like 'Field calls in the hour before the weekly townhall%' and d.day = app.local_date(app.townhall_next(now()))),
  to_char((app.settings()).townhall_time::time - interval '1 hour', 'HH24:MI') || '-' || to_char((app.settings()).townhall_time::time, 'HH24:MI'));
select test.eq('six 10-minute slots in the hour before the townhall', (select count(*) || '/' || min(extract(epoch from s.ends_at - s.starts_at) / 60)::int || '/' || (max(s.ends_at) = app.townhall_next(now()))
  from interview_slots s join interview_days d on d.id = s.day_id where d.note like 'Field calls in the hour before the weekly townhall%' and d.day = app.local_date(app.townhall_next(now()))), '6/10/true');
select test.ok('Fleet sees them', jsonb_array_length(test.r35m('r35m_fleet', 'ops_read', 'field_call_slots')) >= 6);
select test.throws('customer service does not', $$select test.r35m('r35m_cs', 'ops_read', 'field_call_slots')$$);
insert into job_applications (id, role_id, full_name, email, phone, status, knockouts) values (test.id('r35m_app_field'), (select id from hiring_roles where slug = 'field-staff'), 'R35m Driver', 'r35m_driver@example.test', '4165550101', 'interviewed', '{}');
-- r41 (2590): the bar is the AI interview's (hiring_auto_hire_mark, 80), no longer the role's pass mark of 60
insert into ai_interviews (application_id, role_id, questions, state, expires_at, interview_score, recommendation, scored_at)
values (test.id('r35m_app_field'), (select id from hiring_roles where slug = 'field-staff'), '[]', 'scored', now() + interval '7 days', 85, 'live_call', now());
select app.hiring_field_to_call(now());
select test.eq('a field applicant who passed the AI interview is invited to the live call with the booking link',
  (select status from job_applications where id = test.id('r35m_app_field')) || '/' || exists (select 1 from app_events where code = 'applicant_invited' and payload ->> 'application_id' = test.id('r35m_app_field')::text), 'invited/true');

-- REQ-503 (7395): a Sales applicant who passes the AI interview is hired by itself; one under the bar, one the owner held (a hiring_auto_hires row)
-- and one whose old outcome waits for a person (live_call) are not
select test.eq('REQ-503: Sales hired on a pass is the default', (select column_default from information_schema.columns where table_schema = 'public' and table_name = 'program_settings' and column_name = 'hiring_auto_hire_sales'), 'true');
create temp table r503_was as select id, hiring_auto_hire_sales h, hiring_ai_auto_decide d from program_settings;
update program_settings set hiring_auto_hire_sales = true, hiring_ai_auto_decide = true;
insert into job_applications (id, role_id, full_name, email, phone, status, knockouts)
select test.id('r503_' || k), (select id from hiring_roles where va_function = 'sales' and staff_kind is distinct from 'field' order by slug limit 1), 'R503 ' || k, 'r503_' || k || '@example.test', '4165550102', 'interviewed', '{}'
  from unnest(array['pass', 'low', 'held', 'old']) k;
insert into ai_interviews (application_id, role_id, questions, state, expires_at, interview_score, recommendation, scored_at)
select a.id, a.role_id, '[]', 'scored', now() + interval '7 days', case when a.id = test.id('r503_low') then 70 else 85 end, 'hire', now()
  from job_applications a where a.id in (test.id('r503_pass'), test.id('r503_low'), test.id('r503_held'), test.id('r503_old'));
insert into hiring_auto_hires (application_id, score, mark, ok, error, done_at) values (test.id('r503_held'), 0, 80, false, 'held', now());
insert into hiring_ai_outcomes (application_id, outcome, score, mark) values (test.id('r503_old'), 'live_call', 85, 80);
select app.hiring_ai_auto_decide(now());
select test.eq('REQ-503: over the bar is a hire, under it is not', (select outcome from hiring_ai_outcomes where application_id = test.id('r503_pass')) || '/' || ((select outcome from hiring_ai_outcomes where application_id = test.id('r503_low')) = 'hire'), 'hire/false');
select test.eq('REQ-503: only the one who passed is due for the hire', (select string_agg(e ->> 'id', ',') from jsonb_array_elements(public.server_hire_auto_due(50) -> 'applications') e
  where (e ->> 'id')::uuid in (test.id('r503_pass'), test.id('r503_low'), test.id('r503_held'), test.id('r503_old'))), test.id('r503_pass')::text);
-- a fixed Monday far ahead: within 2 hours of a Wednesday townhall the function opens no new slots, and this failed by the clock
select app.townhall_field_slots((timestamp '2031-03-03 10:00') at time zone 'America/Toronto');
select test.ok('REQ-503 (7399): the Wednesday call slots stay open to a Sales applicant invited before auto-hire came on', (select bool_and(r.id = any (d.role_ids)) from hiring_roles r, interview_days d
  where r.va_function = 'sales' and d.note = 'Field calls in the hour before the weekly townhall (1068)' and d.day = (select max(day) from interview_days where note = d.note)));
update program_settings p set hiring_auto_hire_sales = w.h, hiring_ai_auto_decide = w.d from r503_was w where w.id = p.id;
delete from interview_slots where day_id in (select id from interview_days where day between '2031-03-01' and '2031-03-31');
delete from interview_days where day between '2031-03-01' and '2031-03-31';
delete from job_applications where id in (test.id('r503_pass'), test.id('r503_low'), test.id('r503_held'), test.id('r503_old'));

-- ================================================================ 5. the townhall (item 16)
insert into visitor_sessions (id, visitor_id, started_at) select gen_random_uuid(), gen_random_uuid(), now() - interval '7 days' from generate_series(1, 3);
select test.eq('the Admin sees the website''s visitor sessions per weekday (8 weeks), staff do not',
  ((test.r35m('r35m_admin', 'ops_read', 'townhall') -> 'visitors' ->> extract(isodow from (now() - interval '7 days') at time zone 'America/Toronto')::text)::int >= 3) || '/' || (test.r35m('r35m_cs', 'ops_read', 'townhall') -> 'visitors' = 'null'::jsonb or not (test.r35m('r35m_cs', 'ops_read', 'townhall') ? 'visitors')), 'true/true');
select test.eq('an Admin changes the day or the time; nobody else', (test.r35m('r35m_admin', 'admin_do', 'townhall_schedule', '{"weekday": "4", "time": "14:00"}') is not null) || ' ' || (app.settings()).townhall_weekday || ' ' || (app.settings()).townhall_time, 'true 4 14:00');
select test.throws('staff cannot', $$select test.r35m('r35m_cs', 'admin_do', 'townhall_schedule', '{"weekday": "1", "time": "09:00"}')$$);
select test.r35m('r35m_cs', 'ops_do', 'townhall_attend', '{"method": "join"}') is null or true;
select test.ok('the deck has a tile for every staff member, with the week''s numbers',
  (select bool_and(jsonb_typeof(p -> 'points') in ('array', 'null')) and count(*) >= 3 from jsonb_array_elements((select s -> 'people' from jsonb_array_elements(app.townhall_slides(date_trunc('week', now())::date)) s where s ->> 'key' = 'people')) p
    where p ->> 'name' ilike 'r35m%'));
select app.townhall_build(null, test.id('r35m_admin'));
select test.lives('an Admin writes a shout-out', format($$select test.r35m('r35m_admin', 'admin_do', 'townhall_note', %L)$$, jsonb_build_object('deck', (select id from townhall_decks order by week_of desc limit 1), 'key', 'p_' || test.id('r35m_cs'), 'note', 'Fastest replies of the week')));
select test.eq('the shout-out is on the tile', (select p ->> 'shoutout' from jsonb_array_elements((select s -> 'people' from jsonb_array_elements(test.r35m('r35m_cs', 'ops_read', 'townhall') #> '{deck,slides}') s where s ->> 'key' = 'people')) p
  where p ->> 'user_id' = test.id('r35m_cs')::text), 'Fastest replies of the week');
-- a meeting over: the absences recorded, the Admins alerted
update program_settings set townhall_weekday = extract(isodow from app.today() - 1)::int, townhall_minutes = 45;
update program_settings set townhall_min_attendees = 1;   -- (5670) the minimum of 4 is tested in 99_req556_559
insert into townhall_attendance (meeting_at, user_id, method) select app.townhall_next(now() - interval '2 days'), test.id('r35m_cs'), 'checkin';
select app.job_townhall(now());
select test.ok('the meeting is closed with who missed it (not who checked in)', exists (select 1 from townhall_meetings m where test.id('r35m_fleet') = any (m.absent) and not test.id('r35m_cs') = any (m.absent)));
select test.ok('the Admins are alerted to the no-shows', exists (select 1 from app_events where code like 'staff_alert_%' and payload ->> 'rule' = 'townhall_absent'));
select test.ok('the staff list counts the townhalls missed', (test.r35m('r35m_admin', 'admin_read', 'staff_access_facts') -> test.id('r35m_fleet')::text ->> 'townhalls_missed')::int >= 1);

-- ================================================================ 6. the live map's celebrations
update bookings set confirmed_at = now(), sales_staff_id = test.id('r35m_sales'), sales_source = 'offer', sales_attributed_at = now() where id = test.id('booking:CC-R35M1');
select test.eq('a booking confirmed now is celebrated with the car and the Sales credit',
  (select c ->> 'sales' from jsonb_array_elements(app.live_map_pre0470(test.id('r35m_admin'), '{"part": "kpi"}') -> 'celebrations') c where c ->> 'booking_number' = 'CC-R35M1'), 'R35m');

-- ================================================================ 7. rented now is one count of bookings (REQ-1368)
-- each step against the counts before it, so the bookings other files left do not matter
create temp table r35m_rent as select app.rented_now('2026-10-10 10:00 America/Toronto') r;
create or replace function test.r35m_rent() returns text language sql as $$
  select ((n ->> 'on_rent')::int - (r ->> 'on_rent')::int) || '/' || ((n ->> 'not_recorded')::int - (r ->> 'not_recorded')::int)
    from pg_temp.r35m_rent, app.rented_now('2026-10-10 10:00 America/Toronto') n $$;
select test.mk_owner('r35m_rent');
select test.mk_vehicle('r35m_rent' || n, 'r35m_rent') from generate_series(1, 5) n;
select test.mk_renter('r35m_driver');
-- past its return, on a car whose own status is not on rent (as an insurance replacement on a car outside the fleet)
select test.mk_booking('CC-R35RENT1', 'r35m_rent1', 'r35m_driver', '2026-10-01 10:00', '2026-10-05 10:00', 'on_rent');
update vehicles set status = 'exited' where id = test.id('vehicle:r35m_rent1');
select test.eq('rented now: a booking on rent counts, late and whatever the car''s own status', test.r35m_rent(), '1/0');
select test.mk_booking('CC-R35RENT2', 'r35m_rent2', 'r35m_driver', '2026-10-09 10:00', '2026-10-20 10:00', 'confirmed');
select test.eq('rented now: past pickup with no check-in is its own figure, never added in', test.r35m_rent(), '1/1');
select test.mk_booking('CC-R35RENT3', 'r35m_rent3', 'r35m_driver', '2026-10-11 10:00', '2026-10-20 10:00', 'confirmed');
select test.mk_booking('CC-R35RENT4', 'r35m_rent4', 'r35m_driver', '2026-10-01 10:00', '2026-10-20 10:00', 'on_rent');
select app.set_booking_test(test.id('r35m_admin'), test.id('booking:CC-R35RENT4'), true, 'A test booking');
select test.mk_booking('CC-R35RENT5', 'r35m_rent5', 'r35m_driver', '2026-10-01 10:00', '2026-10-20 10:00', 'on_rent', null, 'owner');
select test.eq('rented now: not a later pickup, a test booking or an owner''s own trip', test.r35m_rent(), '1/1');
select test.ok('rented now: the Overview (and so the widget) and the live map show that same count',
  (select d -> 'rented' = r and m -> 'kpi' -> 'on_rent_now' = r -> 'on_rent' and m -> 'kpi' -> 'not_recorded' = r -> 'not_recorded'
     from app.rented_now(now()) r, app.admin_dashboard(test.id('r35m_admin')) d, app.live_map(test.id('r35m_admin'), '{"part": "kpi"}') m));
select test.ok('rented now: only the server may read it',
  not has_function_privilege('authenticated', 'app.rented_now(timestamptz)', 'execute') and has_function_privilege('service_role', 'app.rented_now(timestamptz)', 'execute'));
update program_settings set townhall_min_attendees = 4;   -- back to the default (5670) for the files after this one

-- ================================================================ 7. REQ-345: remote and in-person Sales rates, the drop, sourced-only credit
select test.mk_user('r345_in', 'va', 'sales');
select test.mk_user('r345_re', 'va', 'sales');
select app.staff_set_sales_mode(test.id('r35m_admin'), test.id('r345_re'), 'remote', 'Test: remote');
select test.eq('REQ-345: a Sales person is in person unless set to remote', app.swm_mode(test.id('r345_in')) || '/' || app.swm_mode(test.id('r345_re')), 'in_person/remote');
-- the owner's numbers: this month is still open, so no drop yet
select test.eq('REQ-345: in person 10% under 50 rental days, 15% from 50, 20% from 100',
  (select string_agg(app.swm_rate(test.id('r345_in'), app.month_start(app.today()), d) ->> 'rate_bps', ',' order by d) from unnest(array[49, 50, 99, 100]) d), '1000,1500,1500,2000');
select test.eq('REQ-345: remote 5%, 10% and 15% on the same days, 5 points less on each',
  (select string_agg(app.swm_rate(test.id('r345_re'), app.month_start(app.today()), d) ->> 'rate_bps', ',' order by d) from unnest(array[49, 50, 99, 100]) d), '500,1000,1000,1500');
-- last month is over: 399 touches is one short of the 400
create temp table r345_m as select (app.month_start(app.today()) - interval '1 month')::date m;
insert into sales_touches (staff_id, at, kind, source) select test.id('r345_re'), app.local_midnight((select m from r345_m)) + make_interval(mins => g), 'follow_up', 'manual' from generate_series(1, 399) g;
select test.eq('REQ-345: 399 touches in a finished month: one tier lower, 2.5% below the lowest',
  (select string_agg(app.swm_rate(test.id('r345_re'), (select m from r345_m), d) ->> 'rate_bps', ',' order by d) from unnest(array[49, 50, 100]) d), '250,500,1000');
select test.eq('REQ-345: in person has no touches to log and no drop', app.swm_rate(test.id('r345_in'), (select m from r345_m), 50) ->> 'rate_bps', '1500');
insert into sales_touches (staff_id, at, kind, source) select test.id('r345_re'), app.local_midnight((select m from r345_m)) + interval '1 day', 'dm_reply', 'manual';
select test.eq('REQ-345: 400 touches: no drop',
  (select string_agg(app.swm_rate(test.id('r345_re'), (select m from r345_m), d) ->> 'rate_bps', ',' order by d) from unnest(array[49, 50, 100]) d), '500,1000,1500');
update sales_touches set voided_at = now(), voided_by = test.id('r35m_admin'), void_reason = 'Logged twice' where staff_id = test.id('r345_re') and kind = 'dm_reply';
select test.eq('REQ-345: a voided touch does not count', app.swm_rate(test.id('r345_re'), (select m from r345_m), 50) ->> 'rate_bps', '500');
-- the credit: the same rental, credited to each of them
create function test.r345(p_who text, p_source text, p_sourced boolean) returns text language plpgsql as $$
begin
  update bookings set source = p_source, sales_staff_id = test.id(p_who), sales_source = 'admin', sales_sourced = p_sourced, sales_attributed_at = now() where id = test.id('booking:CC-R35M3');
  return coalesce((select string_agg(c.status, ',') from staff_commissions c where c.booking_id = test.id('booking:CC-R35M3') and c.staff_id = test.id(p_who) and c.kind = 'commission' and c.status not in ('void', 'reversed')), 'none');
end $$;
select test.eq('REQ-345: remote earns on a rental they sourced', test.r345('r345_re', 'phone', true), 'accruing');
select test.eq('REQ-345: remote earns nothing on one they did not source', test.r345('r345_re', 'phone', false), 'none');
select test.eq('REQ-345: remote earns nothing on a walk-in, even marked sourced', test.r345('r345_re', 'walk_in', true), 'none');
select test.eq('REQ-345: in person earns on the same walk-in', test.r345('r345_in', 'walk_in', true), 'accruing');
drop function test.r345(text, text, boolean);
delete from sales_touches where staff_id = test.id('r345_re');
