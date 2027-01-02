-- 99: release 44, part A (migration 2792). Which cars are free for a pickup and a return: available or not with the
-- reason, the next free start for the same length, available first; for Admins, customer service, Sales and fleet only;
-- no renter named.
select test.suite('99 r44 availability a');

select test.mk_user('r44av_sales', 'va', 'sales');
select test.mk_user('r44av_fin', 'va', 'finance');
select test.mk_owner('r44av_owner');
select test.mk_vehicle('r44av_free', 'r44av_owner');
select test.mk_vehicle('r44av_booked', 'r44av_owner');
select test.mk_vehicle('r44av_shop', 'r44av_owner');
select test.mk_renter('r44av_renter');
select test.mk_booking('R44AV-1', 'r44av_booked', 'r44av_renter', '2027-03-02 10:00', '2027-03-06 10:00', 'confirmed');
insert into vehicle_calendar_blocks (vehicle_id, reason, starts_at, ends_at, note)
values (test.id('vehicle:r44av_shop'), 'repair', '2027-03-01 09:00 America/Toronto', '2027-03-03 17:00 America/Toronto', 'brakes');

create or replace function pg_temp.av(p_user text) returns jsonb language sql as $$
  select app.fleet_availability(test.id(p_user), '{"from": "2027-03-03 10:00 America/Toronto", "to": "2027-03-05 10:00 America/Toronto"}')
$$;
create or replace function pg_temp.car(p_label text) returns jsonb language sql as $$
  select c from jsonb_array_elements(pg_temp.av('r44av_sales') -> 'cars') c where (c ->> 'id')::uuid = test.id('vehicle:' || p_label)
$$;

select test.eq('a free car is Available, from the pickup asked', (pg_temp.car('r44av_free') ->> 'available')::boolean, true);
select test.eq('a booked car is Not available: Booked, with its booking number and no renter',
  (pg_temp.car('r44av_booked') ->> 'available') || '/' || (pg_temp.car('r44av_booked') #>> '{reasons,0,label}') || ' ' || (pg_temp.car('r44av_booked') #>> '{reasons,0,booking}')
    || '/' || (position('renter' in lower(pg_temp.car('r44av_booked')::text)) = 0)::text,
  'false/Booked R44AV-1/true');
select test.ok('the booked car''s next free start is after its return (and the turnaround), for the same two days',
  (pg_temp.car('r44av_booked') ->> 'next_free')::timestamptz >= '2027-03-06 10:00 America/Toronto'::timestamptz);
select test.eq('a car in the shop is Not available: Maintenance: repair', (pg_temp.car('r44av_shop') ->> 'available') || '/' || (pg_temp.car('r44av_shop') #>> '{reasons,0,label}'), 'false/Maintenance: repair');
select test.ok('the shop car is free again once the repair ends', (pg_temp.car('r44av_shop') ->> 'next_free')::timestamptz >= '2027-03-03 17:00 America/Toronto'::timestamptz);
select test.ok('available cars come first',
  (select bool_and(not ((c ->> 'available')::boolean and prev_taken)) from (
     select c, coalesce(bool_or(not (c ->> 'available')::boolean) over (order by n rows between unbounded preceding and 1 preceding), false) as prev_taken
       from jsonb_array_elements(pg_temp.av('r44av_sales') -> 'cars') with ordinality x(c, n)) y));
select test.eq('the class filter keeps the class asked',
  (select count(*) from jsonb_array_elements(app.fleet_availability(test.id('r44av_sales'), '{"from": "2027-03-03 10:00 America/Toronto", "to": "2027-03-05 10:00 America/Toronto", "class": "exotic"}') -> 'cars') c
    where (c ->> 'id')::uuid in (test.id('vehicle:r44av_free'), test.id('vehicle:r44av_booked'))), 0::bigint);
select test.throws('finance does not book cars', $$select pg_temp.av('r44av_fin')$$, '%customer service, Sales%');
select test.throws('a return before the pickup is refused',
  $$select app.fleet_availability(test.id('r44av_sales'), '{"from": "2027-03-05 10:00", "to": "2027-03-03 10:00"}')$$, '%after the pickup%');
select test.eq('Sales reads it through the door',
  jsonb_typeof(app.door(test.id('r44av_sales'), 'aal1', 'va_read', 'fleet_availability', '{"from": "2027-03-03 10:00 America/Toronto", "to": "2027-03-05 10:00 America/Toronto", "_va": "sales"}') -> 'cars'), 'array');

-- REQ-318: the portal pages answer fast because these rules, asked once for each booking, keep their plan (written in SQL with a
-- search_path they are planned again on every call: the trips that ended took 14 times as long)
select test.eq('REQ-318: no rule asked for each booking of a list is planned again on every call',
  (select string_agg(p.proname, ', ' order by p.proname) from pg_proc p join pg_language l on l.oid = p.prolang
    where p.pronamespace = 'app'::regnamespace and l.lanname = 'sql' and p.proname in ('booking_paid_cents', 'booking_rental_paid_cents', 'insurer_paid_cents', 'insurer_paid_extra',
      'later_lines_open', 'later_money_free', 'later_money_taken', 'later_money_spare', 'rental_paid_over', 'booking_all_in', 'booking_all_in_pre2370', 'card_part_paid',
      'agreed_return', 'keeping_until', 'extension_asked_until', 'unpaid_hold_over', 'booking_counts_for_owner', 'owner_period_rentals_pre2781', 'owner_period_rentals_pre5612',
      'standard_terms', 'vehicle_split_terms', 'listing_cover_shown', 'seo_match_one', 'call_attempted')), null::text);
-- the same answers: no row stays no row, a number stays a number, and the same car's turnaround
select test.eq('REQ-318: a booking with nothing to give back, no agreed return and a car with no made cover answer as before',
  (select concat_ws('/', app.booking_paid_cents(b.id) = (select coalesce(sum(p.amount_cents), 0) from payments p where p.booking_id = b.id and p.status = 'succeeded' and p.kind in ('charge', 'capture') and p.purpose <> 'deposit'), app.later_money_spare(b.id), app.card_part_paid(b.id, 'deposit'), (select count(*) from app.later_money_free(b.id)),
          app.agreed_return(b.id) is null, to_jsonb(app.listing_cover_shown(b.vehicle_id)) is null,
          app.turnaround_minutes(b.vehicle_id) = coalesce((select v.turnaround_block_minutes from vehicles v where v.id = b.vehicle_id), (app.settings()).turnaround_buffer_minutes, 0))
     from bookings b where b.booking_number = 'R44AV-1'), 't/0/0/0/t/t/t');
begin;   -- read before the commit: two leads of one person are merged then
insert into leads (kind, name, email, phone) values ('contact', 'Robin Twice', 'r318.a@example.test', '+1 (647) 555-0131'), ('contact', 'Robin Twice', 'r318.b@example.test', '6475550131'), ('contact', 'No Phone', 'r318.c@example.test', null);
select test.eq('REQ-318: the same phone written in another way is still the same lead twice, and a lead with no phone is nobody''s',
  (select string_agg(l.email || '>' || coalesce((select string_agg(d.email, ',') from app.lead_duplicates(l) d), '-'), ' ' order by l.email) from leads l where l.email like 'r318.%'),
  'r318.a@example.test>r318.b@example.test r318.b@example.test>r318.a@example.test r318.c@example.test>-');
commit;
